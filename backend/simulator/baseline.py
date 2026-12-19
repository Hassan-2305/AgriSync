"""
Naive MANUAL baseline, written here on purpose to be simple and documented (docs/v2/simulator.md):

  * requests are handled strictly in arrival order (created time) - urgency and fairness rules are ignored;
  * for each request, days and half-hour slots are tried in order; the FIRST machine of each required kind
    (by code, compatible with the tractor chosen) and the FIRST operator (by name) who are free, qualified, on shift
    and not on leave are taken;
  * no travel-time check, no load balancing, no grouping by village.

It reads the same fleet, the same operators, the same leave and the same requests as the real engine, and it
respects the physical hard rules (no double booking, skill, shift, leave, working hours, deadline), so the only
differences in the comparison come from the decision logic. Its travel is measured afterwards with metrics.travel_stats.
"""
from collections import defaultdict
from datetime import timedelta

from django.conf import settings
from django.utils import timezone

from bookings.models import Service
from equipment.models import Category, Equipment, Operator
from scheduling import engine
from scheduling.models import OperatorLeave

from .world import usable


def naive_fcfs(bookings, now=None):
    now = now or timezone.now()
    machines = defaultdict(list)
    for m in Equipment.objects.prefetch_related("compatible_tractors").order_by("code"):
        if usable(m):
            m._allowed = {t.id for t in m.compatible_tractors.all()}
            machines[m.category].append(m)
    operators = list(Operator.objects.filter(is_active=True).order_by("name"))
    on_leave = defaultdict(set)
    for lv in OperatorLeave.objects.all():
        d = lv.start_date
        while d <= lv.end_date:
            on_leave[lv.operator_id].add(d)
            d += timedelta(days=1)
    busy_eq, busy_op = defaultdict(list), defaultdict(list)
    step = timedelta(minutes=settings.SCHEDULE_SLOT_MINUTES)
    results = {}

    def free(table, key, s, e):
        return not any(engine.overlaps(s, e, bs, be) for bs, be in table[key])

    def find_machines(svc, s, e):
        cats = list(svc.required_categories)

        def search(i, chosen):
            if i == len(cats):
                return chosen
            for m in machines[cats[i]]:
                if not free(busy_eq, m.id, s, e):
                    continue
                tractors = [c for c in chosen if c.category == Category.TRACTOR]
                if m.category != Category.TRACTOR and any(t.id not in m._allowed for t in tractors):
                    continue
                found = search(i + 1, chosen + [m])
                if found:
                    return found
            return None
        return search(0, [])

    for b in sorted(bookings, key=lambda x: (x.created_at, x.id)):
        svc = b.service
        dur = timedelta(hours=float(b.estimated_duration_hours))
        first_day = max(b.requested_date, timezone.localdate(now))
        last_day = first_day + timedelta(days=settings.SCHEDULE_HORIZON_DAYS)
        if b.needed_by:
            last_day = min(last_day, b.needed_by)
        found, day = None, first_day
        while day <= last_day and not found:
            ws, we = engine.day_window(day)
            start = max(ws, engine.round_up_to_slot(now))
            while start + dur <= we and not found:
                end = start + dur
                machines_found = find_machines(svc, start, end)
                if machines_found:
                    op = None
                    if svc.operator_skill:
                        for o in operators:
                            lt, le = timezone.localtime(start).time(), timezone.localtime(end).time()
                            if (svc.operator_skill in o.skills and o.shift_start <= lt and le <= o.shift_end
                                    and day not in on_leave[o.id] and free(busy_op, o.id, start, end)):
                                op = o
                                break
                    if op or not svc.operator_skill:
                        found = {"start": start, "end": end, "equipment": machines_found, "operator": op}
                start += step
            day += timedelta(days=1)
        if found:
            for m in found["equipment"]:
                busy_eq[m.id].append((found["start"], found["end"]))
            if found["operator"]:
                busy_op[found["operator"].id].append((found["start"], found["end"]))
            results[b.id] = found
        else:
            results[b.id] = None
    return results
