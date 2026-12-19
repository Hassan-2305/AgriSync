"""Measurements computed from schedules (engine output or the naive baseline). No constants, no invented gains."""
import statistics
from collections import defaultdict
from datetime import timedelta

from django.conf import settings
from django.utils import timezone

from scheduling import engine
from scheduling.models import Reservation


def hrs(delta):
    return round(delta.total_seconds() / 3600, 2)


def assignments_from_reservations(booking_ids):
    """{booking_id: {start, end, equipment:[Equipment], operator: Operator|None}} from the Reservation rows."""
    rows = (Reservation.objects.filter(booking_id__in=booking_ids)
            .select_related("equipment", "operator").order_by("booking_id", "id"))
    out = {}
    for r in rows:
        a = out.setdefault(r.booking_id, {"start": r.start, "end": r.end, "equipment": [], "operator": None})
        if r.equipment_id:
            a["equipment"].append(r.equipment)
        else:
            a["operator"] = r.operator
    return out


def waiting_stats(rows):
    """rows: [{'wait_hours':..., 'days_after_requested':...}] for SCHEDULED requests only."""
    waits = [r["wait_hours"] for r in rows]
    if not waits:
        return {"count": 0, "mean_hours": None, "median_hours": None, "max_hours": None, "mean_days_after_requested": None}
    lag = [r["days_after_requested"] for r in rows]
    return {"count": len(waits), "mean_hours": round(statistics.mean(waits), 1), "median_hours": round(statistics.median(waits), 1),
            "max_hours": round(max(waits), 1), "mean_days_after_requested": round(statistics.mean(lag), 2)}


def travel_stats(assigns, bookings_by_id, operator_only_minutes=True):
    """
    Estimated travel implied by a schedule, measured the SAME way for every schedule (straight-line km / average
    speed, an ESTIMATE). A 'hop' is a resource moving from the depot (first job of its day) or from its previous job.
    `infeasible_hops` counts hops where the gap before the job is shorter than the estimated travel time.
    """
    per_resource = defaultdict(list)
    for bid, a in assigns.items():
        b = bookings_by_id[bid]
        loc, _ = engine.booking_location(b)
        for m in a["equipment"]:
            per_resource[("equipment", m.id)].append((a["start"], a["end"], loc))
        if a["operator"] is not None:
            per_resource[("operator", a["operator"].id)].append((a["start"], a["end"], loc))
    minutes = km = infeasible = hops = 0
    for key, jobs in per_resource.items():
        by_day = defaultdict(list)
        for s, e, loc in jobs:
            by_day[engine.local_date(s)].append((s, e, loc))
        for day, items in by_day.items():
            items.sort()
            prev_loc, free_from = engine.depot_point(), engine.day_window(day)[0]
            for s, e, loc in items:
                if loc is not None and prev_loc is not None:
                    d = engine.haversine_km(prev_loc, loc)
                    m = engine.travel_minutes_for(d)
                    hops += 1
                    if (s - free_from) < timedelta(minutes=m):
                        infeasible += 1
                    if key[0] == "operator" or not operator_only_minutes:
                        minutes += m
                        km += d
                prev_loc, free_from = (loc if loc is not None else prev_loc), e
    return {"minutes": int(minutes), "km": round(km, 1), "hops": hops, "infeasible_hops": infeasible, "estimate": True}


def utilisation(assigns, machines, operators, window_start, days, leaves=None):
    """
    Booked hours inside the window / available hours. Machines: working hours per day x days. Operators: shift length x days
    not on leave. Straight arithmetic on the reservations; nothing else is assumed.
    """
    wh = settings.SCHEDULE_DAY_END_HOUR - settings.SCHEDULE_DAY_START_HOUR
    w_start = engine.day_window(window_start)[0]
    w_end = engine.day_window(window_start + timedelta(days=days - 1))[1]
    booked = defaultdict(float)
    for a in assigns.values():
        s, e = max(a["start"], w_start), min(a["end"], w_end)
        if e <= s:
            continue
        for m in a["equipment"]:
            booked[("equipment", m.id)] += (e - s).total_seconds() / 3600
        if a["operator"] is not None:
            booked[("operator", a["operator"].id)] += (e - s).total_seconds() / 3600
    leave_days = defaultdict(set)
    for lv in leaves or []:
        d = lv.start_date
        while d <= lv.end_date:
            leave_days[lv.operator_id].add(d)
            d += timedelta(days=1)
    rows = []
    for m in machines:
        rows.append({"kind": "equipment", "id": m.id, "name": m.code, "category": m.category, "booked_hours": round(booked[("equipment", m.id)], 1),
                     "available_hours": wh * days, "utilisation_pct": round(booked[("equipment", m.id)] / (wh * days) * 100, 1)})
    for o in operators:
        shift = (o.shift_end.hour + o.shift_end.minute / 60) - (o.shift_start.hour + o.shift_start.minute / 60)
        win_days = [window_start + timedelta(days=i) for i in range(days)]
        avail_days = sum(1 for d in win_days if d not in leave_days[o.id])
        avail = shift * avail_days
        rows.append({"kind": "operator", "id": o.id, "name": o.name, "booked_hours": round(booked[("operator", o.id)], 1),
                     "available_hours": round(avail, 1), "days_on_leave": days - avail_days,
                     "utilisation_pct": round(booked[("operator", o.id)] / avail * 100, 1) if avail else None})
    return rows


def mean_pct(rows, kind=None, category=None, only_used_pool=True):
    pick = [r["utilisation_pct"] for r in rows if (kind is None or r["kind"] == kind) and (category is None or r.get("category") == category)
            and r["utilisation_pct"] is not None]
    return round(statistics.mean(pick), 1) if pick else None


def fmt_t(moment):
    return timezone.localtime(moment).strftime("%a %d %b %H:%M")
