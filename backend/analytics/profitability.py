"""Machine profitability, utilisation and fleet cost.

METHOD (also shown on the Analytics page):
 * Cohort: bookings with status completed whose completed_at falls in the range. Their invoice total is the revenue.
 * Revenue split: a booking's invoice is split over the machines reserved on it in proportion to RESERVED MACHINE-HOURS
   (reservation end - start, summed per machine). A 2-machine job therefore never counts its invoice twice. Operators are
   not machines. If a booking has no machine reservations left, its execution's machine takes it; otherwise it is reported
   as "unattributed". Splits are done in whole paise (largest remainder) so the parts add up exactly.
 * Collected cash: the machine's share of the invoice's amount_paid to date, pro-rata (paid / total) - NOT the same as revenue.
 * Operating hours: execution.engine_hours when this machine was the execution's machine, else actual end - start.
 * Fuel: FuelLog.total_cost with filled_at in range. Maintenance: completed MaintenanceOrder.actual_cost with completed_at in range.
 * Operator cost: WageEntry.amount of the cohort bookings, split over machines by the same reserved-hours share.
 * Utilisation: reserved hours (clipped to the working window) / available hours (days elapsed in range x window length),
   for non-cancelled bookings. Machines added mid-range count from their creation date.
 * OPERATING CONTRIBUTION = revenue - fuel - maintenance - operator cost. It is NOT accounting profit: it leaves out depreciation,
   EMI/interest, insurance, depreciation, overheads, tax and unrecorded costs.
"""
from collections import defaultdict
from datetime import datetime, time, timedelta
from decimal import Decimal

from django.conf import settings
from django.db.models import Count, Sum
from django.utils import timezone

from bookings.models import Booking
from equipment.models import Equipment
from scheduling.models import Reservation

from .common import ZERO, D, hours_between, median, money, pct, split_amount

WORK_START_HOUR = int(getattr(settings, "ANALYTICS_WORK_START_HOUR", 6))
WORK_END_HOUR = int(getattr(settings, "ANALYTICS_WORK_END_HOUR", 18))
UNDERUTILISED_BELOW_PCT = Decimal(str(getattr(settings, "ANALYTICS_UNDERUTILISED_PCT", 25)))
HIGH_COST_FACTOR = Decimal(str(getattr(settings, "ANALYTICS_HIGH_COST_FACTOR", "1.5")))
MIN_PEERS_FOR_COST_FLAG = 3

METHOD = [
    "Revenue: the invoice total of jobs completed in the range, split across the machines on each job by reserved machine-hours, so a multi-machine job is never counted twice. Operators are not machines.",
    "Collected cash: each machine's share of the cash already received on those invoices (paid / total). Invoiced revenue and collected cash are different numbers.",
    "Operating hours: the field record's engine hours for the job's main machine, otherwise actual end minus start. Jobs with no recorded hours are counted in 'jobs without hours'.",
    "Fuel and maintenance are costs incurred in the range (fuel fill-ups; completed work orders with a recorded cost). Operator cost is the wage entries of the same jobs, split by the same machine-hour share.",
    f"Utilisation = reserved hours inside the {WORK_START_HOUR:02d}:00-{WORK_END_HOUR:02d}:00 working window / available hours (days elapsed in the range x {WORK_END_HOUR - WORK_START_HOUR} h).",
    f"Flags: underutilised = below {UNDERUTILISED_BELOW_PCT}% utilisation; high cost per hour = more than {HIGH_COST_FACTOR}x the median of its category (or of the fleet when the category has fewer than {MIN_PEERS_FOR_COST_FLAG} machines with data).",
    "OPERATING CONTRIBUTION = revenue - fuel - maintenance - operator cost. It is an operating view, NOT accounting profit: depreciation, EMI/interest, insurance, overheads, tax and costs nobody recorded are not deducted.",
]


def window_hours(start, end):
    """Hours of [start, end) that fall inside the daily working window (local time)."""
    if end <= start:
        return ZERO
    tz = timezone.get_current_timezone()
    first = timezone.localtime(start, tz).date()
    last = timezone.localtime(end - timedelta(microseconds=1), tz).date()
    total = ZERO
    day = first
    while day <= last:
        w0 = timezone.make_aware(datetime.combine(day, time(WORK_START_HOUR)), tz)
        w1 = timezone.make_aware(datetime.combine(day, time(WORK_END_HOUR)), tz)
        lo, hi = max(start, w0), min(end, w1)
        if hi > lo:
            total += Decimal((hi - lo).total_seconds()) / Decimal(3600)
        day += timedelta(days=1)
    return total.quantize(Decimal("0.01"))


def utilisation_by_machine(rng, today=None):
    """{equipment_id: {reserved_hours, available_hours, idle_hours, utilisation_pct}} for EVERY machine, plus the fleet row under key None."""
    today = today or timezone.localdate()
    elapsed_end = min(rng.end, today)
    out = {}
    fleet_reserved = fleet_available = ZERO
    if rng.elapsed_days(today) == 0:
        return {e.id: {"reserved_hours": ZERO, "available_hours": ZERO, "idle_hours": ZERO, "utilisation_pct": None}
                for e in Equipment.objects.all()} | {None: {"reserved_hours": ZERO, "available_hours": ZERO, "idle_hours": ZERO, "utilisation_pct": None}}
    lo = rng.start_dt
    hi = timezone.make_aware(datetime.combine(elapsed_end + timedelta(days=1), time.min))
    reserved = defaultdict(lambda: ZERO)
    qs = (Reservation.objects.filter(equipment__isnull=False, start__lt=hi, end__gt=lo)
          .exclude(booking__status=Booking.Status.CANCELLED).values_list("equipment_id", "start", "end"))
    for eq_id, s, e in qs:
        reserved[eq_id] += window_hours(max(s, lo), min(e, hi))
    per_day = Decimal(WORK_END_HOUR - WORK_START_HOUR)
    for eq in Equipment.objects.only("id", "created_at"):
        first_day = max(rng.start, timezone.localtime(eq.created_at).date())
        days = max(0, (elapsed_end - first_day).days + 1)
        available = per_day * days
        res = min(reserved[eq.id], available) if available else ZERO
        out[eq.id] = {"reserved_hours": res, "available_hours": available, "idle_hours": max(ZERO, available - res),
                      "utilisation_pct": pct(res, available)}
        fleet_reserved += res
        fleet_available += available
    out[None] = {"reserved_hours": fleet_reserved, "available_hours": fleet_available,
                 "idle_hours": max(ZERO, fleet_available - fleet_reserved), "utilisation_pct": pct(fleet_reserved, fleet_available)}
    return out


def _actual_hours(booking, equipment_id):
    """(hours, source) of the work this machine did on a completed booking, or (None, None) if nothing was recorded."""
    ex = getattr(booking, "execution", None)
    if ex is not None and ex.equipment_id == equipment_id and ex.engine_hours and ex.engine_hours > 0:
        return D(ex.engine_hours), "engine"
    h = hours_between(booking.actual_start, booking.actual_end)
    if h > 0:
        return h, "actual"
    if ex is not None and ex.end_at:
        h = hours_between(ex.start_at, ex.end_at)
        if h > 0:
            return h, "actual"
    return None, None


def _job_acres(booking):
    ex = getattr(booking, "execution", None)
    if ex is not None:
        if ex.approved_acres:
            return D(ex.approved_acres)
        if ex.actual_acres:
            return D(ex.actual_acres)
    if booking.service.billing_unit == "acre" and booking.actual_quantity:
        return D(booking.actual_quantity)
    return None


def machine_shares(bookings):
    """{booking_id: [(equipment_id, reserved_hours)]} from reservations; falls back to the execution's machine with weight 1."""
    ids = [b.id for b in bookings]
    hours = defaultdict(lambda: defaultdict(lambda: ZERO))
    for bid, eid, s, e in Reservation.objects.filter(booking_id__in=ids, equipment__isnull=False).values_list(
            "booking_id", "equipment_id", "start", "end"):
        hours[bid][eid] += hours_between(s, e)
    shares = {}
    for b in bookings:
        if hours.get(b.id):
            shares[b.id] = list(hours[b.id].items())
        else:
            ex = getattr(b, "execution", None)
            if ex is not None and ex.equipment_id:
                shares[b.id] = [(ex.equipment_id, Decimal(1))]
            else:
                shares[b.id] = []
    return shares


def _fuel_by_machine(rng):
    try:
        from fieldwork.models import FuelLog
    except ImportError:
        return {}
    return dict(FuelLog.objects.filter(filled_at__gte=rng.start_dt, filled_at__lt=rng.end_dt)
                .values_list("equipment_id").annotate(t=Sum("total_cost")))


def _maintenance_by_machine(rng):
    try:
        from fleet.models import MaintenanceOrder
    except ImportError:
        return {}, {}
    rows = (MaintenanceOrder.objects.filter(status="completed", completed_at__gte=rng.start_dt, completed_at__lt=rng.end_dt)
            .values("equipment_id").annotate(t=Sum("actual_cost"), n=Count("id")))
    return {r["equipment_id"]: D(r["t"]) for r in rows}, {r["equipment_id"]: r["n"] for r in rows}


def _wages_by_booking(booking_ids):
    try:
        from finance.models import WageEntry
    except ImportError:
        return {}
    return dict(WageEntry.objects.filter(booking_id__in=booking_ids).values_list("booking_id").annotate(t=Sum("amount")))


def _cost_flags(rows):
    """Add the high-cost-per-hour flag by comparing each machine with the median of its category (or the fleet)."""
    fleet_vals = [r["cost_per_hour"] for r in rows if r["cost_per_hour"] is not None]
    by_cat = defaultdict(list)
    for r in rows:
        if r["cost_per_hour"] is not None:
            by_cat[r["category"]].append(r["cost_per_hour"])
    for r in rows:
        cph = r["cost_per_hour"]
        r["cost_per_hour_benchmark"] = None
        if cph is None:
            continue
        peers = by_cat[r["category"]] if len(by_cat[r["category"]]) >= MIN_PEERS_FOR_COST_FLAG else fleet_vals
        if len(peers) >= MIN_PEERS_FOR_COST_FLAG:
            bench = median(peers)
            r["cost_per_hour_benchmark"] = bench
            if bench and bench > 0 and cph > bench * HIGH_COST_FACTOR:
                r["flags"].append("high_cost_per_hour")


def machine_profitability(rng, category=None, today=None):
    today = today or timezone.localdate()
    cohort = list(Booking.objects.filter(status=Booking.Status.COMPLETED, completed_at__gte=rng.start_dt, completed_at__lt=rng.end_dt)
                  .select_related("invoice", "service"))
    try:  # the field-work app is optional for this report
        from fieldwork.models import JobExecution  # noqa: F401
        for b in cohort:
            getattr(b, "execution", None)  # warm lazily; one query per booking is fine for report sizes
    except ImportError:
        pass
    shares = machine_shares(cohort)
    wages = _wages_by_booking([b.id for b in cohort])
    fuel = _fuel_by_machine(rng)
    maint, maint_n = _maintenance_by_machine(rng)
    util = utilisation_by_machine(rng, today)

    equipment = list(Equipment.objects.all().order_by("category", "code"))
    if category:
        equipment = [e for e in equipment if e.category == category]
    acc = {e.id: {"jobs": set(), "hours": ZERO, "hours_missing": 0, "acres": ZERO, "revenue": ZERO, "collected": ZERO, "operator": ZERO}
           for e in Equipment.objects.all()}
    un = {"jobs": 0, "revenue": ZERO, "collected": ZERO, "operator": ZERO}
    total_revenue = total_collected = total_operator = ZERO
    jobs_total = 0
    for b in cohort:
        inv = getattr(b, "invoice", None)
        revenue = D(inv.total_amount) if inv else ZERO
        paid = D(inv.amount_paid) if inv else ZERO
        wage = D(wages.get(b.id))
        total_revenue += revenue
        total_collected += paid
        total_operator += wage
        jobs_total += 1
        sh = shares[b.id]
        if not sh:
            un["jobs"] += 1
            un["revenue"] += revenue
            un["collected"] += paid
            un["operator"] += wage
            continue
        weights = [h for _, h in sh]
        rev_parts, paid_parts, wage_parts = split_amount(revenue, weights), split_amount(paid, weights), split_amount(wage, weights)
        acres = _job_acres(b)
        for (eid, _), rv, pd, wg in zip(sh, rev_parts, paid_parts, wage_parts):
            a = acc[eid]
            a["jobs"].add(b.id)
            a["revenue"] += rv
            a["collected"] += pd
            a["operator"] += wg
            h, _src = _actual_hours(b, eid)
            if h is None:
                a["hours_missing"] += 1
            else:
                a["hours"] += h
            if acres:
                a["acres"] += acres

    rows = []
    for e in equipment:
        a = acc[e.id]
        f, m, o = D(fuel.get(e.id)), D(maint.get(e.id)), a["operator"]
        cost = f + m + o
        u = util.get(e.id) or util[None]
        cph = (cost / a["hours"]).quantize(Decimal("0.01")) if a["hours"] > 0 and cost > 0 else (ZERO if a["hours"] > 0 else None)
        flags = []
        if u["available_hours"] > 0 and u["utilisation_pct"] is not None and Decimal(str(u["utilisation_pct"])) < UNDERUTILISED_BELOW_PCT \
                and e.status == Equipment.Status.AVAILABLE:
            flags.append("underutilised")
        contribution = a["revenue"] - cost
        if cost > 0 and contribution < 0:
            flags.append("negative_contribution")
        rows.append({
            "id": e.id, "code": e.code, "name": e.name, "category": e.category, "category_label": e.get_category_display(),
            "status": e.status, "jobs": len(a["jobs"]), "operating_hours": a["hours"], "jobs_without_hours": a["hours_missing"],
            "acres": a["acres"], "revenue_invoiced": money(a["revenue"]), "revenue_collected": money(a["collected"]),
            "fuel_cost": money(f), "maintenance_cost": money(m), "maintenance_orders": maint_n.get(e.id, 0),
            "operator_cost": money(o), "total_operating_cost": money(cost), "operating_contribution": money(contribution),
            "contribution_margin_pct": pct(contribution, a["revenue"]) if a["revenue"] > 0 else None,
            "cost_per_hour": cph, "revenue_per_hour": (a["revenue"] / a["hours"]).quantize(Decimal("0.01")) if a["hours"] > 0 else None,
            "reserved_hours": u["reserved_hours"], "available_hours": u["available_hours"], "idle_hours": u["idle_hours"],
            "utilisation_pct": u["utilisation_pct"], "flags": flags,
        })
    _cost_flags(rows)
    rows.sort(key=lambda r: (r["operating_contribution"], r["revenue_invoiced"]), reverse=True)
    for i, r in enumerate(rows, 1):
        r["rank"] = i

    all_fuel = sum((D(v) for v in fuel.values()), ZERO)
    all_maint = sum(maint.values(), ZERO)
    totals = {
        "jobs": jobs_total, "revenue_invoiced": money(total_revenue), "revenue_collected": money(total_collected),
        "fuel_cost": money(all_fuel), "maintenance_cost": money(all_maint), "operator_cost": money(total_operator),
        "operating_contribution": money(total_revenue - all_fuel - all_maint - total_operator),
        "reserved_hours": util[None]["reserved_hours"], "available_hours": util[None]["available_hours"],
        "utilisation_pct": util[None]["utilisation_pct"],
        "unattributed": {"jobs": un["jobs"], "revenue_invoiced": money(un["revenue"]), "revenue_collected": money(un["collected"]),
                         "operator_cost": money(un["operator"]),
                         "note": "Completed jobs with no machine reservation and no machine on the field record; their revenue is in the totals but in no machine row."},
    }
    return {"range": rng.as_dict(), "rows": rows, "totals": totals, "method": METHOD,
            "thresholds": {"underutilised_below_pct": float(UNDERUTILISED_BELOW_PCT), "high_cost_factor": float(HIGH_COST_FACTOR),
                           "work_window": f"{WORK_START_HOUR:02d}:00-{WORK_END_HOUR:02d}:00"},
            "disclaimer": "Operating contribution is NOT accounting profit (no depreciation, EMI, insurance, overheads or tax)."}
