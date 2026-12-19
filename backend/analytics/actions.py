"""Operational action centre: an alert ENGINE.

Alerts are never stored. Every call re-reads the live tables and builds the alerts from the rows themselves, so an alert
vanishes the moment its cause is fixed (the machine is serviced, the invoice paid, the tool returned...). Only the manager's
decision about an alert (acknowledge / resolve / snooze) is persisted in analytics.AlertState, keyed by the alert's stable key.
If a cleared condition comes back later, the old decision is dropped and the alert is open again (a new occurrence).

Each generator is isolated: one broken/missing data source drops only its own alerts and is reported in `warnings`.
"""
import logging
from dataclasses import dataclass, field
from datetime import datetime, time, timedelta

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import status as http

from config.exceptions import BusinessError

from .common import safe_section
from .models import AlertState

log = logging.getLogger(__name__)

SEVERITIES = ("critical", "high", "medium", "low")
SEVERITY_RANK = {s: i for i, s in enumerate(SEVERITIES)}
# Documented thresholds (override in settings.py if needed)
NEEDED_BY_SOON_DAYS = int(getattr(settings, "ACTIONS_NEEDED_BY_SOON_DAYS", 3))
EMI_WINDOW_DAYS = int(getattr(settings, "ACTIONS_EMI_WINDOW_DAYS", 7))
LEAVE_LOOKAHEAD_DAYS = int(getattr(settings, "ACTIONS_LEAVE_LOOKAHEAD_DAYS", 30))
SUBSIDY_STALE_DAYS = int(getattr(settings, "ACTIONS_SUBSIDY_STALE_DAYS", 30))
MAX_SNOOZE_HOURS = 24 * 30

TYPES = {
    "maintenance_due": "Maintenance overdue",
    "breakdown_bookings": "Breakdown affecting bookings",
    "urgent_unassigned": "Urgent job unassigned",
    "leave_conflict": "Operator leave conflict",
    "rain_risk": "Rainfall risk",
    "tool_overdue": "Tool return overdue",
    "low_stock": "Low spare-parts stock",
    "payment_overdue": "Farmer payment overdue",
    "emi_due": "EMI due",
    "subsidy_pending": "Subsidy pending",
    "missed_call": "Missed call to return",
    "field_dispute": "Field job needs review",
    "sync_conflict": "Sync conflict to review",
    "harvest_followup_pending": "Harvest follow-up pending",
}
# Types an operator may see (operational, no money) - and then only where the operator is personally involved.
OPERATOR_TYPES = {"maintenance_due", "breakdown_bookings", "leave_conflict", "rain_risk", "field_dispute"}


@dataclass
class Alert:
    key: str
    type: str
    severity: str
    title: str
    explanation: str
    entity: dict
    action: str
    link: str
    timestamp: object
    operator_ids: set = field(default_factory=set)


@dataclass
class Ctx:
    now: object
    today: object
    booking_ops: dict   # booking_id -> operator ids reserved on it (active bookings)
    equipment_ops: dict  # equipment_id -> operator ids working with it on active bookings


def _inr(v):
    return f"₹{v:,.0f}"


def _d(dt):
    return timezone.localtime(dt).strftime("%d %b %H:%M") if dt else "-"


def _day_start(d):
    return timezone.make_aware(datetime.combine(d, time.min))


def build_ctx(now=None):
    from bookings.models import Booking
    from scheduling.models import Reservation
    now = now or timezone.now()
    booking_ops, equip_by_booking = {}, {}
    rows = (Reservation.objects.filter(booking__status__in=[Booking.Status.SCHEDULED, Booking.Status.IN_PROGRESS], end__gt=now - timedelta(days=1))
            .values_list("booking_id", "equipment_id", "operator_id"))
    for bid, eid, oid in rows:
        if oid:
            booking_ops.setdefault(bid, set()).add(oid)
        if eid:
            equip_by_booking.setdefault(bid, set()).add(eid)
    equipment_ops = {}
    for bid, eids in equip_by_booking.items():
        for e in eids:
            equipment_ops.setdefault(e, set()).update(booking_ops.get(bid, set()))
    return Ctx(now=now, today=timezone.localdate(), booking_ops=booking_ops, equipment_ops=equipment_ops)


# ------------------------------------------------------------------ generators
def gen_maintenance(ctx):
    from equipment.models import Equipment
    from fleet.services import hours_overdue, is_allocatable, maintenance_status
    out = []
    qs = Equipment.objects.filter(status=Equipment.Status.AVAILABLE, next_service_hours__isnull=False, engine_hours__isnull=False)
    for e in qs:
        st = maintenance_status(e)
        if st not in ("service_overdue", "service_due", "service_approaching"):
            continue
        left = e.hours_to_service
        if st == "service_overdue":
            blocked = not is_allocatable(e)[0]
            sev = "critical" if blocked else "high"
            title = f"{e.code} service overdue by {hours_overdue(e):.0f} h"
            why = f"{e.name} is at {e.engine_hours} h on the meter; service was due at {e.next_service_hours} h."
            if blocked:
                why += " Mandatory service block is on, so it can no longer be allocated to new jobs."
        elif st == "service_due":
            sev, title = "medium", f"{e.code} service due now"
            why = f"{e.name} is at {e.engine_hours} h; service point {e.next_service_hours} h reached."
        else:
            sev, title = "low", f"{e.code} service due in {left:.0f} h"
            why = f"{e.name} is at {e.engine_hours} h; next service at {e.next_service_hours} h."
        out.append(Alert(f"maintenance:{e.id}", "maintenance_due", sev, title, why, {"type": "equipment", "id": e.id, "label": f"{e.code} {e.name}"},
                         "Book a service work order before the next job; swap the machine on upcoming bookings if it is blocked.",
                         "/fleet", ctx.now, operator_ids=set(ctx.equipment_ops.get(e.id, ()))))
    return out


def gen_breakdown_bookings(ctx):
    from equipment.models import Equipment
    from scheduling.models import Reservation
    bad = [Equipment.Status.BREAKDOWN, Equipment.Status.UNDER_REPAIR, Equipment.Status.MAINTENANCE, Equipment.Status.OUT_OF_SERVICE]
    res = (Reservation.objects.filter(equipment__status__in=bad, end__gt=ctx.now, booking__status__in=["scheduled", "in_progress"])
           .select_related("equipment", "booking").order_by("start"))
    groups = {}
    for r in res:
        groups.setdefault(r.equipment_id, []).append(r)
    reported = {}
    try:
        from fleet.models import BreakdownIncident
        for i in BreakdownIncident.objects.exclude(status="resolved"):
            reported[i.equipment_id] = i
    except ImportError:
        pass
    out = []
    for eid, rs in groups.items():
        e = rs[0].equipment
        bookings = {r.booking_id: r.booking for r in rs}
        active = any(b.status == "in_progress" for b in bookings.values())
        soon = rs[0].start <= ctx.now + timedelta(hours=48)
        sev = "critical" if (active or soon) else "high"
        refs = ", ".join(b.reference for b in list(bookings.values())[:4]) + ("..." if len(bookings) > 4 else "")
        inc = reported.get(eid)
        title = f"{e.code} is {e.get_status_display().lower()}: {len(bookings)} booking(s) affected"
        why = f"{e.name} cannot work but is still reserved on {refs}. First affected start: {_d(rs[0].start)}."
        ops = set()
        for bid in bookings:
            ops |= ctx.booking_ops.get(bid, set())
        out.append(Alert(f"breakdown:{eid}", "breakdown_bookings", sev, title, why, {"type": "equipment", "id": eid, "label": f"{e.code} {e.name}"},
                         "Open the breakdown recovery plan and approve a replacement machine or new dates.", "/fleet",
                         inc.reported_at if inc else ctx.now, operator_ids=ops))
    return out


def gen_urgent_unassigned(ctx):
    from bookings.models import Booking
    soon = ctx.today + timedelta(days=NEEDED_BY_SOON_DAYS)
    qs = (Booking.objects.filter(status=Booking.Status.PENDING).filter(Q(urgency__gte=1) | Q(needed_by__isnull=False, needed_by__lte=soon))
          .select_related("farmer__village", "service"))
    out = []
    for b in qs:
        days_left = (b.needed_by - ctx.today).days if b.needed_by else None
        critical = b.urgency >= 2 or (days_left is not None and days_left <= 1)
        parts = []
        if b.urgency:
            parts.append(f"urgency {'critical' if b.urgency >= 2 else 'high'}" + (f" ({b.urgency_reason})" if b.urgency_reason else ""))
        if days_left is not None:
            parts.append("needed by " + b.needed_by.strftime("%d %b") + (f" ({days_left} day(s) left)" if days_left >= 0 else f" - {-days_left} day(s) past"))
        out.append(Alert(f"unassigned:{b.id}", "urgent_unassigned", "critical" if critical else "high",
                         f"{b.reference} not scheduled: {b.service.name} for {b.farmer.name}",
                         f"{b.farmer.village.name} - {'; '.join(parts)}. No machine or operator is reserved yet.",
                         {"type": "booking", "id": b.id, "label": b.reference}, "Open scheduling and allocate this job, or contact the farmer for a new date.",
                         "/scheduling", b.created_at))
    return out


def gen_leave_conflict(ctx):
    from scheduling.models import OperatorLeave, Reservation
    out = []
    horizon = ctx.today + timedelta(days=LEAVE_LOOKAHEAD_DAYS)
    for lv in OperatorLeave.objects.filter(end_date__gte=ctx.today, start_date__lte=horizon).select_related("operator"):
        lo, hi = _day_start(max(lv.start_date, ctx.today)), _day_start(lv.end_date + timedelta(days=1))
        rs = list(Reservation.objects.filter(operator=lv.operator, start__lt=hi, end__gt=lo, booking__status__in=["scheduled", "in_progress"])
                  .select_related("booking").order_by("start"))
        if not rs:
            continue
        refs = ", ".join(r.booking.reference for r in rs[:4])
        sev = "critical" if rs[0].start <= ctx.now + timedelta(hours=24) else "high"
        out.append(Alert(f"leave:{lv.id}", "leave_conflict", sev,
                         f"{lv.operator.name} on leave but booked for {len(rs)} job(s)",
                         f"Leave {lv.start_date:%d %b} to {lv.end_date:%d %b}" + (f" ({lv.reason})" if lv.reason else "") + f"; still reserved on {refs}. First clash: {_d(rs[0].start)}.",
                         {"type": "operator", "id": lv.operator_id, "label": lv.operator.name}, "Reassign these jobs to another operator in Scheduling.",
                         "/scheduling", lv.created_at, operator_ids={lv.operator_id}))
    return out


def gen_rain(ctx):
    from weather.services import affected_bookings
    out = []
    for r in affected_bookings():
        day = datetime.fromisoformat(r["scheduled_date"]).date() if isinstance(r["scheduled_date"], str) else r["scheduled_date"]
        sev = "high" if (day - ctx.today).days <= 1 else "medium"
        note = " (simulated weather data)" if r.get("simulated") else ""
        dry = r.get("suggested_dates") or []
        out.append(Alert(f"rain:{r['booking_id']}", "rain_risk", sev, f"{r['reference']} in {r['village']} may be disrupted by rain",
                         f"{' '.join(r['reasons'])}{note} Job on {day:%d %b} for {r['farmer']}." + (f" Suggested dry dates: {', '.join(str(x) for x in dry)}." if dry else ""),
                         {"type": "booking", "id": r["booking_id"], "label": r["reference"]},
                         "Review the weather board and consider rescheduling; nothing is changed automatically.", "/weather", ctx.now,
                         operator_ids=set(ctx.booking_ops.get(r["booking_id"], ()))))
    return out


def gen_tool_overdue(ctx):
    from toolrental.models import OPEN_STATUSES, ToolPolicy, ToolRental
    from toolrental.services import days_overdue
    review = ToolPolicy.get().unreachable_review_days
    out = []
    for r in ToolRental.objects.filter(status__in=OPEN_STATUSES).select_related("tool", "farmer__village"):
        days = days_overdue(r, ctx.now)
        if days <= 0:
            continue
        sev = "critical" if days >= review else ("high" if days >= 3 else "medium")
        out.append(Alert(f"tool:{r.id}", "tool_overdue", sev, f"{r.tool.code} {r.tool.name} is {days} day(s) overdue",
                         f"With {r.farmer.name} ({r.farmer.village.name}); was due {r.expected_return_date:%d %b}." + (" Marked unreachable." if r.status == "unreachable" else ""),
                         {"type": "tool_rental", "id": r.id, "label": f"{r.tool.code} - {r.farmer.name}"},
                         "Call the farmer (draft message in Tool rentals) and arrange the return.", "/tools", _day_start(r.expected_return_date)))
    return out


def gen_low_stock(ctx):
    from fleet.services import low_stock_parts
    out = []
    for p in low_stock_parts().prefetch_related("compatible_equipment"):
        eq = ", ".join(e.code for e in list(p.compatible_equipment.all())[:5])
        out.append(Alert(f"part:{p.id}", "low_stock", "high" if p.stock == 0 else "medium",
                         f"{p.name} {'out of stock' if p.stock == 0 else 'running low'} ({p.stock} left, minimum {p.min_stock})",
                         f"SKU {p.sku}" + (f"; supplier {p.supplier}" if p.supplier else "") + (f"; fits {eq}" if eq else "") + ".",
                         {"type": "spare_part", "id": p.id, "label": f"{p.sku} {p.name}"}, "Reorder the part and record the stock-in in Fleet health.", "/fleet", ctx.now))
    return out


def gen_payment_overdue(ctx):
    from finance.models import Invoice
    groups = {}
    qs = (Invoice.objects.filter(status__in=["unpaid", "partial"], due_date__lt=ctx.today).select_related("farmer__village"))
    for inv in qs:
        if inv.deferred_until_harvest and inv.expected_payment_date and inv.expected_payment_date >= ctx.today:
            continue  # the farmer has an agreed later date: not overdue by agreement
        g = groups.setdefault(inv.farmer_id, {"farmer": inv.farmer, "amount": 0, "n": 0, "oldest": inv.due_date})
        g["amount"] += inv.outstanding
        g["n"] += 1
        g["oldest"] = min(g["oldest"], inv.due_date)
    out = []
    for fid, g in groups.items():
        age = (ctx.today - g["oldest"]).days
        sev = "critical" if age > 60 else ("high" if age > 30 else "medium")
        f = g["farmer"]
        out.append(Alert(f"dues:{fid}", "payment_overdue", sev, f"{f.name} owes {_inr(g['amount'])} past due",
                         f"{g['n']} invoice(s) overdue; the oldest was due {g['oldest']:%d %b} ({age} day(s) ago). Village: {f.village.name}.",
                         {"type": "farmer", "id": fid, "label": f.name}, "Open the Khata, send a reminder or agree a payment date.",
                         f"/khata?farmer={fid}", _day_start(g["oldest"])))
    return out


def gen_emi(ctx):
    from finance.models import EmiPayment
    until = ctx.today + timedelta(days=EMI_WINDOW_DAYS)
    out = []
    for e in EmiPayment.objects.exclude(status="paid").filter(due_date__lte=until).select_related("asset"):
        late = (ctx.today - e.due_date).days
        sev = "critical" if late > 0 else ("high" if (e.due_date - ctx.today).days <= 3 else "medium")
        when = f"{late} day(s) overdue (was due {e.due_date:%d %b})" if late > 0 else (f"due {e.due_date:%d %b}" if late < 0 else "due today")
        out.append(Alert(f"emi:{e.id}", "emi_due", sev, f"EMI {_inr(e.amount)} for {e.asset.name}: {when}",
                         f"Instalment {e.sequence}" + (f" of {e.asset.tenure_months}" if e.asset.tenure_months else "") + (f", lender {e.asset.lender}" if e.asset.lender else "") + ".",
                         {"type": "emi", "id": e.id, "label": f"{e.asset.name} #{e.sequence}"}, "Pay the instalment and mark it paid in Equipment finance.",
                         "/equipment-finance", _day_start(e.due_date)))
    return out


def gen_subsidy(ctx):
    from finance.models import SubsidyClaim
    out = []
    for c in SubsidyClaim.objects.filter(status__in=["applied", "under_review", "approved"]).select_related("asset"):
        age = (ctx.now - c.updated_at).days
        missing = sum(1 for d in (c.documents or []) if not d.get("received"))
        stale = age >= SUBSIDY_STALE_DAYS
        sev = "medium" if (stale or c.status == "approved") else "low"
        out.append(Alert(f"subsidy:{c.id}", "subsidy_pending", sev,
                         f"Subsidy claim for {c.asset.name} is {c.get_status_display().lower()}" + (f" for {age} days" if age else ""),
                         f"{c.scheme_name}: expected {_inr(c.expected_amount)} (an example percentage, not a guaranteed entitlement)." + (f" {missing} document(s) not yet received." if missing else ""),
                         {"type": "subsidy_claim", "id": c.id, "label": f"{c.asset.name} - {c.scheme_name}"},
                         "Follow up with the scheme office and update the claim status." if c.status != "approved" else "Chase the payout and record it when received.",
                         "/equipment-finance", c.updated_at))
    return out


def gen_missed_calls(ctx):
    from crm.models import BookingRequest
    out = []
    for r in BookingRequest.objects.filter(source="missed_call", status__in=["new", "follow_up"]).select_related("village"):
        hours = (ctx.now - r.created_at).total_seconds() / 3600
        sev = "critical" if hours > 72 else ("high" if hours > 24 else "medium")
        who = r.caller_name or r.phone or "unknown caller"
        out.append(Alert(f"request:{r.id}", "missed_call", sev, f"Missed call from {who} not returned",
                         f"Received {_d(r.created_at)} ({int(hours)} h ago)" + (f", village {r.village.name}" if r.village_id else "") + f". Status: {r.get_status_display().lower()}.",
                         {"type": "request", "id": r.id, "label": f"Request #{r.id} {who}"}, "Call back and convert the request into a booking, or close it.", "/inbox", r.created_at))
    return out


def gen_field_disputes(ctx):
    from fieldwork.models import JobExecution
    out = []
    qs = (JobExecution.objects.filter(Q(status="disputed") | Q(needs_review=True)).exclude(status="verified")
          .select_related("booking__farmer", "operator"))
    for x in qs:
        why = x.review_reason or ("The farmer disputed the recorded work." if x.status == "disputed" else "Recorded work differs from the booking.")
        out.append(Alert(f"dispute:{x.id}", "field_dispute", "high", f"{x.booking.reference}: field record needs manager review",
                         f"{x.booking.farmer.name}. {why}", {"type": "booking", "id": x.booking_id, "label": x.booking.reference},
                         "Open the booking, compare the field record and verify or correct it.", f"/bookings?booking={x.booking_id}", x.updated_at,
                         operator_ids={x.operator_id} if x.operator_id else set()))
    return out


def gen_sync_conflicts(ctx):
    from fieldwork.models import SyncOperation
    out = []
    for s in SyncOperation.objects.filter(status="conflict", resolved=False).select_related("booking"):
        label = s.booking.reference if s.booking_id else f"sync {str(s.op_id)[:8]}"
        out.append(Alert(f"sync:{s.id}", "sync_conflict", "medium", f"Offline sync conflict on {label}",
                         f"{s.message or s.code or 'A queued field action conflicted with newer data.'} Received {_d(s.received_at)}.",
                         {"type": "booking" if s.booking_id else "sync", "id": s.booking_id or s.id, "label": label},
                         "Check the booking and decide which version is right.", f"/bookings?booking={s.booking_id}" if s.booking_id else "/bookings", s.received_at))
    return out


def gen_harvest_followups(ctx):
    from bookings.models import FollowUp
    cutoff = ctx.now - timedelta(days=1)
    qs = (FollowUp.objects.filter(status=FollowUp.Status.RECOMMENDED, created_at__lt=cutoff)
          .select_related("source_booking__farmer__village", "target_service"))
    out = []
    for f in qs:
        b = f.source_booking
        out.append(Alert(f"harvest_followup:{f.id}", "harvest_followup_pending", "medium",
                         f"Straw reaper follow-up pending: {b.farmer.name} ({b.reference})",
                         f"{b.farmer.village.name} - {f.recommended_quantity} acres were harvested; no residue-management booking has been confirmed yet. "
                         "Unmanaged stubble is often burned, which can cost farmers Kisan Samman Nidhi and MSP sales.",
                         {"type": "booking", "id": b.id, "label": b.reference}, "Confirm the straw reaper booking or dismiss the recommendation with a note.",
                         "/bookings?tab=followups", f.created_at))
    return out


GENERATORS = [
    ("maintenance_due", gen_maintenance), ("breakdown_bookings", gen_breakdown_bookings), ("urgent_unassigned", gen_urgent_unassigned),
    ("leave_conflict", gen_leave_conflict), ("rain_risk", gen_rain), ("tool_overdue", gen_tool_overdue), ("low_stock", gen_low_stock),
    ("payment_overdue", gen_payment_overdue), ("emi_due", gen_emi), ("subsidy_pending", gen_subsidy), ("missed_call", gen_missed_calls),
    ("field_dispute", gen_field_disputes), ("sync_conflict", gen_sync_conflicts),
    ("harvest_followup_pending", gen_harvest_followups),
]


def generate_alerts(now=None):
    """-> (alerts, failed_types). Pure read of live data (no writes)."""
    ctx = build_ctx(now)
    alerts, failed = [], []
    for name, fn in GENERATORS:
        warnings = []
        found = safe_section(name, lambda fn=fn: fn(ctx), [], warnings)
        if warnings:
            failed.append(name)
        alerts.extend(found)
    return alerts, failed


# ------------------------------------------------------------------ persisted state
def _log(state, user, what, note=""):
    entry = {"at": timezone.now().isoformat(), "by": user.username if user else None, "event": what}
    if note:
        entry["note"] = note
    state.history = (state.history or [])[-19:] + [entry]


def reconcile(alerts, failed_types, now=None):
    """Housekeeping from the full live alert set: mark vanished conditions as cleared; reopen returned ones; end expired snoozes.
    -> {key: AlertState} for the keys that currently have a row."""
    now = now or timezone.now()
    present = {a.key: a for a in alerts}
    rows = {s.key: s for s in AlertState.objects.filter(Q(key__in=list(present)) | Q(cleared_at__isnull=True))}
    for key, st in rows.items():
        a = present.get(key)
        if a is None:
            if st.cleared_at is None and st.alert_type not in failed_types:
                st.cleared_at = now
                _log(st, None, "condition_cleared")
                st.save(update_fields=["cleared_at", "history"])
            continue
        changed = ["last_seen_at", "title", "alert_type"]
        st.last_seen_at, st.title, st.alert_type = now, a.title[:250], a.type
        if st.cleared_at is not None:  # same key, new occurrence: previous decision no longer applies
            st.cleared_at, st.status, st.by, st.at, st.note, st.snoozed_until = None, AlertState.Status.OPEN, None, None, "", None
            _log(st, None, "reappeared")
            changed += ["cleared_at", "status", "by", "at", "note", "snoozed_until", "history"]
        elif st.status == AlertState.Status.SNOOZED and st.snoozed_until and st.snoozed_until <= now:
            st.status, st.snoozed_until = AlertState.Status.OPEN, None
            _log(st, None, "snooze_expired")
            changed += ["status", "snoozed_until", "history"]
        st.save(update_fields=changed)
    return {k: v for k, v in rows.items() if k in present}


def _serialize(a, st):
    return {
        "key": a.key, "type": a.type, "type_label": TYPES[a.type], "severity": a.severity, "title": a.title, "explanation": a.explanation,
        "entity": a.entity, "recommended_action": a.action, "link": a.link, "timestamp": a.timestamp,
        "status": st.status if st else "open", "status_by": st.by.username if st and st.by_id else None,
        "status_at": st.at if st else None, "note": st.note if st else "", "snoozed_until": st.snoozed_until if st else None,
    }


def list_alerts(user, severity=None, types=None, status="active", now=None):
    """Alerts visible to `user`, newest-severity first. Operators only get operational alerts that involve them."""
    alerts, failed = generate_alerts(now)
    states = reconcile(alerts, failed, now)
    is_manager = getattr(user, "role", None) == "manager"
    if not is_manager:
        op = getattr(user, "operator_profile", None)
        alerts = [a for a in alerts if op and a.type in OPERATOR_TYPES and op.id in a.operator_ids]
    rows = []
    for a in alerts:
        st = states.get(a.key)
        row = _serialize(a, st)
        if not is_manager:
            row["status_by"] = None
            row["note"] = ""
        rows.append(row)
    rows.sort(key=lambda r: (SEVERITY_RANK[r["severity"]], r["timestamp"]))
    counts = {"open": 0, "acknowledged": 0, "snoozed": 0, "resolved": 0}
    for r in rows:
        counts[r["status"]] += 1
    visible = rows
    if severity:
        sev = set(severity)
        visible = [r for r in visible if r["severity"] in sev]
    if types:
        t = set(types)
        visible = [r for r in visible if r["type"] in t]
    if status == "active":
        visible = [r for r in visible if r["status"] in ("open", "acknowledged")]
    elif status != "all":
        visible = [r for r in visible if r["status"] == status]
    return {"results": visible, "counts": counts, "total": len(visible), "warnings": failed, "generated_at": now or timezone.now()}


def summary(user, now=None):
    data = list_alerts(user, status="all", now=now)
    by_sev = {s: 0 for s in SEVERITIES}
    for r in data["results"]:
        if r["status"] == "open":
            by_sev[r["severity"]] += 1
    return {"open": sum(by_sev.values()), "by_severity": by_sev, "acknowledged": data["counts"]["acknowledged"],
            "snoozed": data["counts"]["snoozed"], "resolved": data["counts"]["resolved"], "warnings": data["warnings"], "generated_at": data["generated_at"]}


@transaction.atomic
def set_state(key, new_status, user, note="", hours=None, now=None):
    """Acknowledge / resolve / snooze / reopen an alert that currently exists."""
    now = now or timezone.now()
    alerts, failed = generate_alerts(now)
    alert = next((a for a in alerts if a.key == key), None)
    if alert is None:
        raise BusinessError("This alert no longer exists: its condition has been cleared.", code="alert_not_found", status_code=http.HTTP_404_NOT_FOUND)
    reconcile(alerts, failed, now)
    st, _ = AlertState.objects.select_for_update().get_or_create(key=key, defaults={"alert_type": alert.type, "title": alert.title[:250]})
    st.status, st.by, st.at, st.note, st.cleared_at = new_status, user, now, (note or "")[:300], None
    st.snoozed_until = None
    st.alert_type, st.title, st.last_seen_at = alert.type, alert.title[:250], now
    if new_status == AlertState.Status.SNOOZED:
        try:
            hours = float(hours)
        except (TypeError, ValueError):
            hours = None
        if not hours or hours <= 0 or hours > MAX_SNOOZE_HOURS:
            raise BusinessError(f"Snooze needs a number of hours between 1 and {MAX_SNOOZE_HOURS}.", code="invalid_snooze", status_code=http.HTTP_400_BAD_REQUEST)
        st.snoozed_until = now + timedelta(hours=hours)
    _log(st, user, new_status, st.note)
    st.save()
    return _serialize(alert, st)
