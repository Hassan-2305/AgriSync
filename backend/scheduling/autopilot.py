"""
Autopilot recommendations: every item is derived from live data (queue, reservations, fleet status, leave, a dry
run of the engine). Nothing here is canned text. Each recommendation can carry an `action` the UI can execute.
"""
from datetime import timedelta

from django.utils import timezone
from django.utils.dateparse import parse_datetime

from bookings.models import Booking
from equipment.models import Equipment

from . import engine
from .engine import Context, local_date, queue_order, stamp
from .models import Reservation

_JOINS = ("service", "farmer__village", "field__village")


def run_preview_items(booking_ids=None, ctx=None):
    """Dry-run the pending queue in memory. Returns (items, ctx). Writes nothing."""
    ctx = ctx or Context()
    queue = Booking.objects.filter(status=Booking.Status.PENDING).select_related(*_JOINS)
    if booking_ids:
        queue = queue.filter(id__in=booking_ids)
    items = []
    for booking, info in queue_order(queue, ctx.cfg, ctx.now):
        decision = ctx.decide(booking, queue=info)
        ctx.commit(decision)
        items.append(decision.as_item())
    return items


def find_conflicts(now=None):
    """Scheduled, not yet started reservations that can no longer be honoured: machine down, operator on leave."""
    now = now or timezone.now()
    out = []
    qs = (Reservation.objects.filter(end__gt=now, booking__status=Booking.Status.SCHEDULED)
          .select_related("equipment", "operator", "booking__farmer"))
    leaves = {}
    from .models import OperatorLeave
    for lv in OperatorLeave.objects.filter(end_date__gte=timezone.localdate()):
        leaves.setdefault(lv.operator_id, []).append(lv)
    for r in qs:
        if r.equipment_id and r.equipment.status != Equipment.Status.AVAILABLE:
            out.append(dict(booking=r.booking_id, reference=r.booking.reference, farmer_name=r.booking.farmer.name, resource_type="equipment",
                            resource_id=r.equipment_id, resource=r.equipment.code, code="maintenance",
                            reason=f"{r.equipment.code} is {Equipment.Status(r.equipment.status).label.lower()} but is booked {stamp(r.start)}"))
        elif r.operator_id:
            d1, d2 = local_date(r.start), local_date(r.end - timedelta(seconds=1))
            for lv in leaves.get(r.operator_id, []):
                if lv.start_date <= d2 and d1 <= lv.end_date:
                    out.append(dict(booking=r.booking_id, reference=r.booking.reference, farmer_name=r.booking.farmer.name, resource_type="operator",
                                    resource_id=r.operator_id, resource=r.operator.name, code="on_leave",
                                    reason=f"{r.operator.name} is on leave {lv.start_date:%d %b}-{lv.end_date:%d %b} but is booked {stamp(r.start)}"))
                    break
    return out


def recommendations():
    ctx = Context()
    recs = []
    items = run_preview_items(ctx=ctx)
    ok = [i for i in items if i["scheduled"]]
    bad = [i for i in items if not i["scheduled"]]
    if items:
        reordered = sum(1 for i in items if i["explanation"].get("queue") and i["explanation"]["queue"]["position"] != i["explanation"]["queue"]["fair_position"])
        recs.append(dict(
            id="preview-batch", severity="info", title=f"{len(ok)} of {len(items)} pending requests can be scheduled now",
            detail=(f"Autopilot found a conflict-free plan for {len(ok)} request{'s' if len(ok) != 1 else ''}"
                    + (f"; {reordered} are served out of arrival order because of urgency." if reordered else ".")
                    + (f" {len(bad)} cannot be placed yet." if bad else "")),
            action=dict(type="preview", label="Preview plan")))
    for i in bad:
        q = i["explanation"].get("queue") or {}
        sev = "critical" if (q.get("effective_urgency", 0) >= 2) else "warning"
        recs.append(dict(id=f"blocked-{i['booking']}", severity=sev, booking=i["booking"], reference=i["reference"],
                         title=f"{i['reference']} ({i['farmer_name']}) cannot be placed", detail=i["message"],
                         action=dict(type="open_booking", label="Open booking")))
    pending_urgent = [(b, info) for b, info in queue_order(Booking.objects.filter(status=Booking.Status.PENDING).select_related(*_JOINS), ctx.cfg, ctx.now)
                      if info["effective_urgency"] >= 1 and any(i["booking"] == b.id and i["scheduled"] for i in items)]
    for b, info in pending_urgent[:3]:
        item = next(i for i in items if i["booking"] == b.id)
        recs.append(dict(id=f"urgent-{b.id}", severity="critical" if info["effective_urgency"] >= 2 else "warning", booking=b.id, reference=b.reference,
                         title=f"{b.reference} is {info['urgency_label']} urgency", detail=f"{info['reason']} Earliest conflict-free slot: {stamp(parse_datetime(item['start']))}.",
                         action=dict(type="allocate_one", label="Auto-allocate now")))
    for c in find_conflicts()[:5]:
        booking = Booking.objects.select_related(*_JOINS).get(pk=c["booking"])
        rctx = Context(exclude_booking_ids=[booking.id])
        d = rctx.decide(booking)
        action = dict(type="open_booking", label="Open booking")
        detail = c["reason"] + "."
        if d.ok:
            detail += f" Suggested move: {d.message}"
            action = dict(type="reschedule", label="Apply suggested move", booking=booking.id, start=d.plan.start.isoformat(),
                          equipment_ids=[m.id for m in d.plan.equipment], operator_id=d.plan.operator.id if d.plan.operator else None)
        else:
            detail += f" No replacement slot found: {d.message}"
        recs.append(dict(id=f"conflict-{c['booking']}-{c['resource_id']}", severity="critical", booking=c["booking"], reference=c["reference"],
                         title=f"{c['reference']} ({c['farmer_name']}) needs to move", detail=detail, action=action))
    order = {"critical": 0, "warning": 1, "info": 2}
    recs.sort(key=lambda r: order[r["severity"]])
    return recs
