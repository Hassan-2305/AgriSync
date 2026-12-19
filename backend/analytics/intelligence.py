"""Village, service, crop, seasonal, service-level and downtime reports. Every figure is an ORM aggregate / row read.

Conventions (shown to the user as `notes`): demand is counted by Booking.requested_date in the range (cancelled bookings are
reported separately); invoiced money is by Invoice.created_at; cash collected is by Payment.paid_at; outstanding is the live
balance of unpaid invoices today (a state, not a flow, so it ignores the range).
"""
from collections import defaultdict
from datetime import datetime, time, timedelta
from decimal import Decimal

from django.db.models import Count, DecimalField, ExpressionWrapper, F, Q, Sum
from django.db.models.functions import Coalesce, TruncMonth
from django.utils import timezone

from bookings.models import Booking, Service
from equipment.models import Equipment
from finance.models import Invoice, Payment

from .common import ZERO, D, hours_between, median, money, pct, percentile
from .ranges import season_label, season_of_month

MONEY = DecimalField(max_digits=14, decimal_places=2)
OUTSTANDING = ExpressionWrapper(F("total_amount") - F("amount_paid"), output_field=MONEY)
ON_TIME_GRACE_MINUTES = 60  # a job finishing within this long after its scheduled end still counts as on time
NO_CROP = "Not recorded"
DRILL_LIMIT = 500


def _demand_qs(rng):
    return Booking.objects.filter(requested_date__gte=rng.start, requested_date__lte=rng.end)


def _crop_name(raw):
    return (raw or "").strip().title() or NO_CROP


# --------------------------------------------------------------------------- villages
def village_report(rng):
    rows = {}

    def row(vid, name, district=""):
        return rows.setdefault(vid, {"village_id": vid, "village": name, "district": district, "bookings": 0, "completed": 0,
                                     "cancelled": 0, "acres": ZERO, "revenue_invoiced": ZERO, "cash_collected": ZERO,
                                     "outstanding": ZERO, "overdue": ZERO, "farmers": 0})
    today = timezone.localdate()
    for r in (_demand_qs(rng).values("farmer__village_id", "farmer__village__name", "farmer__village__district")
              .annotate(n=Count("id"), done=Count("id", filter=Q(status="completed")), canc=Count("id", filter=Q(status="cancelled")))):
        x = row(r["farmer__village_id"], r["farmer__village__name"], r["farmer__village__district"])
        x["bookings"], x["completed"], x["cancelled"] = r["n"], r["done"], r["canc"]
    inv = Invoice.objects.filter(created_at__gte=rng.start_dt, created_at__lt=rng.end_dt)
    for r in inv.values("farmer__village_id", "farmer__village__name", "farmer__village__district").annotate(t=Sum("total_amount")):
        row(r["farmer__village_id"], r["farmer__village__name"], r["farmer__village__district"])["revenue_invoiced"] = D(r["t"])
    pay = Payment.objects.filter(paid_at__gte=rng.start_dt, paid_at__lt=rng.end_dt)
    for r in pay.values("invoice__farmer__village_id", "invoice__farmer__village__name", "invoice__farmer__village__district").annotate(t=Sum("amount")):
        row(r["invoice__farmer__village_id"], r["invoice__farmer__village__name"], r["invoice__farmer__village__district"])["cash_collected"] = D(r["t"])
    unpaid = Invoice.objects.exclude(status=Invoice.Status.PAID)
    for r in (unpaid.values("farmer__village_id", "farmer__village__name", "farmer__village__district")
              .annotate(t=Sum(OUTSTANDING), od=Sum(OUTSTANDING, filter=Q(due_date__lt=today)))):
        x = row(r["farmer__village_id"], r["farmer__village__name"], r["farmer__village__district"])
        x["outstanding"], x["overdue"] = D(r["t"]), D(r["od"])
    for r in Booking.objects.filter(requested_date__gte=rng.start, requested_date__lte=rng.end, status="completed").values(
            "farmer__village_id").annotate(a=Sum("actual_quantity", filter=Q(service__billing_unit="acre"))):
        if r["farmer__village_id"] in rows:
            rows[r["farmer__village_id"]]["acres"] = D(r["a"])
    from farmers.models import Farmer
    for r in Farmer.objects.filter(is_active=True).values("village_id", "village__name", "village__district").annotate(n=Count("id")):
        if r["village_id"] in rows:
            rows[r["village_id"]]["farmers"] = r["n"]
    out = sorted(rows.values(), key=lambda x: (x["revenue_invoiced"], x["bookings"]), reverse=True)
    for x in out:
        for k in ("revenue_invoiced", "cash_collected", "outstanding", "overdue"):
            x[k] = money(x[k])
    return {"range": rng.as_dict(), "rows": out, "totals": {
        "bookings": sum(x["bookings"] for x in out), "revenue_invoiced": money(sum((x["revenue_invoiced"] for x in out), ZERO)),
        "cash_collected": money(sum((x["cash_collected"] for x in out), ZERO)), "outstanding": money(sum((x["outstanding"] for x in out), ZERO)),
        "overdue": money(sum((x["overdue"] for x in out), ZERO))},
        "notes": ["Bookings are counted by requested date; invoiced money by invoice date; cash by payment date.",
                  "Outstanding and overdue are the balances of unpaid job invoices today, whatever the range. Tool-rental dues are not included.",
                  "Acres = actual acres of completed acre-billed jobs."]}


# --------------------------------------------------------------------------- services & crops
def service_report(rng):
    rows = {}
    for s in Service.objects.all():
        rows[s.id] = {"service_id": s.id, "service": s.name, "billing_unit": s.billing_unit, "bookings": 0, "completed": 0, "cancelled": 0,
                      "quantity": ZERO, "revenue_invoiced": ZERO, "avg_ticket": None}
    for r in _demand_qs(rng).values("service_id").annotate(n=Count("id"), done=Count("id", filter=Q(status="completed")),
                                                            canc=Count("id", filter=Q(status="cancelled")),
                                                            q=Sum("quantity", filter=~Q(status="cancelled"))):
        x = rows[r["service_id"]]
        x["bookings"], x["completed"], x["cancelled"], x["quantity"] = r["n"], r["done"], r["canc"], D(r["q"])
    for r in Invoice.objects.filter(created_at__gte=rng.start_dt, created_at__lt=rng.end_dt).values("booking__service_id").annotate(
            t=Sum("total_amount"), n=Count("id")):
        x = rows[r["booking__service_id"]]
        x["revenue_invoiced"] = money(D(r["t"]))
        x["avg_ticket"] = money(D(r["t"]) / r["n"]) if r["n"] else None
    out = sorted(rows.values(), key=lambda x: (x["bookings"], x["revenue_invoiced"]), reverse=True)
    out = [x for x in out if x["bookings"] or x["revenue_invoiced"]]
    return {"range": rng.as_dict(), "rows": out, "notes": ["Demand by requested date; quantity excludes cancelled bookings and is in each service's own unit."]}


def crop_report(rng):
    """Crop-specific service usage via Booking.field -> crm.FarmField.crop (bookings with no field fall under 'Not recorded')."""
    cells = defaultdict(lambda: defaultdict(int))
    acres = defaultdict(lambda: ZERO)
    for r in (_demand_qs(rng).exclude(status="cancelled").values("field__crop", "service__name")
              .annotate(n=Count("id"), a=Sum("field__declared_acres"))):
        crop = _crop_name(r["field__crop"])
        cells[crop][r["service__name"]] += r["n"]
        acres[crop] += D(r["a"])
    services = sorted({s for c in cells.values() for s in c})
    rows = [{"crop": crop, "total": sum(c.values()), "services": dict(c), "field_acres": acres[crop]} for crop, c in cells.items()]
    rows.sort(key=lambda x: (x["crop"] == NO_CROP, -x["total"], x["crop"]))
    known = sum(x["total"] for x in rows if x["crop"] != NO_CROP)
    all_ = sum(x["total"] for x in rows)
    return {"range": rng.as_dict(), "services": services, "rows": rows, "coverage_pct": pct(known, all_),
            "notes": ["Needs the booking to be linked to a saved field with a crop; others are grouped under 'Not recorded'.",
                      "field_acres adds each booking's whole field area (declared acres), so a field booked twice counts twice; it is a size indicator, not worked area."]}


# --------------------------------------------------------------------------- seasonal
def seasonal_report(rng):
    months = {}
    by_service = defaultdict(lambda: defaultdict(int))
    qs = (_demand_qs(rng).exclude(status="cancelled").annotate(m=TruncMonth("requested_date"))
          .values("m", "service__name").annotate(n=Count("id"), done=Count("id", filter=Q(status="completed"))))

    def month_row(m):
        return months.setdefault(m, {"month": m.strftime("%Y-%m"), "label": m.strftime("%b %Y"), "season": season_of_month(m.month),
                                     "season_label": season_label(season_of_month(m.month)), "bookings": 0, "completed": 0,
                                     "revenue_invoiced": ZERO, "services": {}})
    for r in qs:
        x = month_row(r["m"])
        x["bookings"] += r["n"]
        x["completed"] += r["done"]
        x["services"][r["service__name"]] = r["n"]
        by_service[r["service__name"]][x["month"]] = r["n"]
    for r in (Invoice.objects.filter(created_at__gte=rng.start_dt, created_at__lt=rng.end_dt)
              .annotate(m=TruncMonth("created_at")).values("m").annotate(t=Sum("total_amount"))):
        m = r["m"].date() if hasattr(r["m"], "date") else r["m"]
        month_row(m)["revenue_invoiced"] = money(D(r["t"]))
    # every month of the range appears, even with zero demand (a gap IS information)
    cur = rng.start.replace(day=1)
    while cur <= rng.end:
        month_row(cur)
        cur = (cur.replace(day=28) + timedelta(days=4)).replace(day=1)
    ordered = [months[k] for k in sorted(months)]
    seasons = {}
    for m in ordered:
        year = int(m["month"][:4]) if not (m["season"] == "rabi" and int(m["month"][5:]) <= 3) else int(m["month"][:4]) - 1
        s = seasons.setdefault((m["season"], year), {"season": m["season"], "label": f"{m['season_label']} {year}" + (f"-{str(year + 1)[2:]}" if m["season"] == "rabi" else ""),
                                                     "bookings": 0, "completed": 0, "revenue_invoiced": ZERO})
        s["bookings"] += m["bookings"]
        s["completed"] += m["completed"]
        s["revenue_invoiced"] += D(m["revenue_invoiced"])
    for s in seasons.values():
        s["revenue_invoiced"] = money(s["revenue_invoiced"])
    service_names = sorted(by_service)
    return {"range": rng.as_dict(), "months": ordered, "seasons": list(seasons.values()), "service_names": service_names,
            "notes": ["Seasons: Kharif Jun-Oct, Rabi Nov-Mar, Zaid Apr-May (defined once in analytics/ranges.py).",
                      "Demand counts non-cancelled bookings by requested month; revenue by invoice month."]}


# --------------------------------------------------------------------------- service levels
def _start_moment(b):
    return b.started_at or b.actual_start or b.scheduled_start


def service_level_report(rng):
    """Waiting time (booking created -> job started, else scheduled start) and on-time completion."""
    waits = defaultdict(list)
    all_waits = []
    for b in (Booking.objects.filter(created_at__gte=rng.start_dt, created_at__lt=rng.end_dt).exclude(status="cancelled")
              .select_related("service").only("created_at", "started_at", "actual_start", "scheduled_start", "service__name")):
        st = _start_moment(b)
        if st is None:
            continue
        h = max(0.0, (st - b.created_at).total_seconds() / 3600)
        waits[b.service.name].append(h)
        all_waits.append(h)

    def wstats(vals):
        if not vals:
            return {"count": 0, "avg_hours": None, "median_hours": None, "p90_hours": None}
        return {"count": len(vals), "avg_hours": round(sum(vals) / len(vals), 1), "median_hours": round(median(vals), 1),
                "p90_hours": round(percentile(vals, 0.9), 1)}
    buckets = [("Same day (under 24 h)", 0, 24), ("1-2 days", 24, 72), ("3-6 days", 72, 168), ("A week or more", 168, None)]
    hist = [{"bucket": label, "count": sum(1 for v in all_waits if v >= lo and (hi is None or v < hi))} for label, lo, hi in buckets]
    waiting_now = Booking.objects.filter(status=Booking.Status.PENDING).count()

    done = list(Booking.objects.filter(status="completed", completed_at__gte=rng.start_dt, completed_at__lt=rng.end_dt)
                .select_related("service", "farmer__village"))
    grace = timedelta(minutes=ON_TIME_GRACE_MINUTES)
    per = defaultdict(lambda: {"on_time": 0, "late": 0, "unmeasurable": 0})
    late_rows = []
    for b in done:
        late_by, reasons = None, []
        if b.scheduled_end and b.completed_at > b.scheduled_end + grace:
            late_by = b.completed_at - b.scheduled_end
            reasons.append(f"finished {hours_between(b.scheduled_end, b.completed_at)} h after the scheduled end")
        if b.needed_by and timezone.localtime(b.completed_at).date() > b.needed_by:
            reasons.append(f"finished after the needed-by date ({b.needed_by:%d %b})")
        measurable = bool(b.scheduled_end or b.needed_by)
        p = per[b.service.name]
        if not measurable:
            p["unmeasurable"] += 1
        elif reasons:
            p["late"] += 1
            late_rows.append({"booking_id": b.id, "reference": b.reference, "farmer": b.farmer.name, "village": b.farmer.village.name,
                              "service": b.service.name, "completed_at": b.completed_at, "reasons": reasons})
        else:
            p["on_time"] += 1
    on_time = sum(p["on_time"] for p in per.values())
    late = sum(p["late"] for p in per.values())
    by_service = [{"service": s, **p, "on_time_pct": pct(p["on_time"], p["on_time"] + p["late"])} for s, p in sorted(per.items())]
    return {"range": rng.as_dict(),
            "waiting": {**wstats(all_waits), "histogram": hist, "pending_now": waiting_now,
                        "by_service": [{"service": s, **wstats(v)} for s, v in sorted(waits.items())]},
            "on_time": {"on_time": on_time, "late": late, "unmeasurable": sum(p["unmeasurable"] for p in per.values()),
                        "on_time_pct": pct(on_time, on_time + late), "by_service": by_service, "late_jobs": late_rows[:50]},
            "notes": ["Waiting = booking created to job start (actual start, else the scheduled start). It measures how long farmers wait, not how fast staff react.",
                      f"On time = completed within {ON_TIME_GRACE_MINUTES} min of the scheduled end and not after the needed-by date. Jobs with neither are 'unmeasurable'."]}


# --------------------------------------------------------------------------- downtime & maintenance
def _union_hours(intervals):
    """Total length in hours of the union of (start, end) intervals (so an incident and its repair order are not double counted)."""
    total = ZERO
    cur_s = cur_e = None
    for s, e in sorted(intervals):
        if cur_e is None or s > cur_e:
            if cur_e is not None:
                total += hours_between(cur_s, cur_e)
            cur_s, cur_e = s, e
        else:
            cur_e = max(cur_e, e)
    if cur_e is not None:
        total += hours_between(cur_s, cur_e)
    return total


def downtime_report(rng, now=None):
    now = now or timezone.now()
    lo, hi = rng.start_dt, min(rng.end_dt, now)
    iv = defaultdict(list)
    inc_n = defaultdict(int)
    ord_n = defaultdict(lambda: {"preventive": 0, "breakdown": 0, "inspection": 0})
    cost = defaultdict(lambda: ZERO)
    warnings = []
    try:
        from fleet.models import BreakdownIncident, MaintenanceOrder
        for i in BreakdownIncident.objects.filter(reported_at__lt=hi).filter(Q(resolved_at__isnull=True) | Q(resolved_at__gt=lo)):
            s, e = max(i.reported_at, lo), min(i.resolved_at or now, hi)
            if e > s:
                iv[i.equipment_id].append((s, e))
            if lo <= i.reported_at < rng.end_dt:
                inc_n[i.equipment_id] += 1
        # a repair order with a stored incident is the same outage; breakdown/preventive orders without one add repair time
        for o in MaintenanceOrder.objects.exclude(status="cancelled").filter(opened_at__lt=hi).filter(Q(completed_at__isnull=True) | Q(completed_at__gt=lo)):
            if o.kind != "inspection":
                s, e = max(o.opened_at, lo), min(o.completed_at or now, hi)
                if e > s:
                    iv[o.equipment_id].append((s, e))
        for o in MaintenanceOrder.objects.exclude(status="cancelled").filter(opened_at__gte=lo, opened_at__lt=rng.end_dt):
            ord_n[o.equipment_id][o.kind] += 1
        for o in MaintenanceOrder.objects.filter(status="completed", completed_at__gte=lo, completed_at__lt=rng.end_dt):
            cost[o.equipment_id] += D(o.actual_cost)
    except ImportError:
        warnings.append("fleet")
    calendar_hours = Decimal((hi - lo).total_seconds() / 3600) if hi > lo else ZERO
    rows = []
    for e in Equipment.objects.all():
        down = _union_hours(iv.get(e.id, []))
        n = ord_n[e.id]
        rows.append({"id": e.id, "code": e.code, "name": e.name, "category_label": e.get_category_display(), "status": e.status,
                     "incidents": inc_n[e.id], "downtime_hours": down.quantize(Decimal("0.1")),
                     "downtime_pct": pct(down, calendar_hours), "work_orders": sum(n.values()), "preventive_orders": n["preventive"],
                     "breakdown_orders": n["breakdown"], "inspections": n["inspection"], "maintenance_cost": money(cost[e.id])})
    rows.sort(key=lambda r: (r["downtime_hours"], r["work_orders"]), reverse=True)
    return {"range": rng.as_dict(), "rows": rows, "warnings": warnings,
            "totals": {"incidents": sum(r["incidents"] for r in rows), "downtime_hours": sum((r["downtime_hours"] for r in rows), ZERO),
                       "work_orders": sum(r["work_orders"] for r in rows)},
            "notes": ["Downtime = time a machine was in a breakdown incident or in a repair/preventive work order, overlapping periods counted once, clipped to the range and to now.",
                      "Percent is of calendar hours (24 h a day), not working hours. Maintenance frequency counts work orders opened in the range."]}


# --------------------------------------------------------------------------- drill-down
DIMENSIONS = ("village", "service", "crop", "month")


def drilldown(rng, dimension, value):
    qs = _demand_qs(rng).select_related("farmer__village", "service", "field", "invoice")
    if dimension == "village":
        qs = qs.filter(farmer__village_id=value)
    elif dimension == "service":
        qs = qs.filter(service_id=value)
    elif dimension == "crop":
        qs = qs.filter(field__isnull=True) if value == NO_CROP else qs.filter(field__crop__iexact=value)
    elif dimension == "month":
        y, m = [int(p) for p in value.split("-")]
        qs = qs.filter(requested_date__year=y, requested_date__month=m)
    rows = []
    for b in qs.order_by("-requested_date", "-id")[:DRILL_LIMIT + 1]:
        inv = getattr(b, "invoice", None)
        rows.append({"id": b.id, "reference": b.reference, "farmer": b.farmer.name, "village": b.farmer.village.name, "service": b.service.name,
                     "crop": _crop_name(b.field.crop) if b.field_id else NO_CROP, "status": b.status, "requested_date": b.requested_date,
                     "quantity": b.quantity, "invoiced": inv.total_amount if inv else None, "paid": inv.amount_paid if inv else None,
                     "outstanding": (inv.total_amount - inv.amount_paid) if inv else None})
    truncated = len(rows) > DRILL_LIMIT
    return {"range": rng.as_dict(), "dimension": dimension, "value": value, "rows": rows[:DRILL_LIMIT], "truncated": truncated}
