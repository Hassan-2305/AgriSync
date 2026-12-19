"""
Scenario 1 - Monsoon demand surge (seed drilling).

REAL code used: weather.services (village_status, confirm_readiness with a WeatherSimulation override),
bookings.services.create_booking, scheduling.scheduler.preview_plan / apply_plan (the Autopilot engine, which
uses scheduling.engine.queue_order for the fair queue). The naive manual baseline is the only simulator-written logic.
"""
from collections import Counter
from datetime import timedelta

from django.conf import settings
from django.utils import timezone

from bookings.models import Booking
from equipment.models import Category, Equipment, Operator
from scheduling import engine
from scheduling.models import OperatorLeave, SchedulingConfig
from scheduling.scheduler import apply_plan, preview_plan
from weather import services as wx
from weather.models import WeatherSimulation

from . import baseline, metrics, world

ROLE_JUSTIFIED = {5: (1, "Seed already bought; sowing must finish before the next rain"),
                  11: (2, "Neighbours sown last week; delay risks the yield")}
ACRES = [6, 8, 8, 10, 10, 12, 14, 16]


def _explain(item, limit=10):
    e = item.get("explanation") or {}
    return {
        "summary": e.get("summary"), "reasons_selected": e.get("reasons_selected", []),
        "excluded": [x for x in (e.get("excluded") or []) if x.get("code") != "ranked_lower"][:limit],
        "ranked_lower": len([x for x in (e.get("excluded") or []) if x.get("code") == "ranked_lower"]),
        "warnings": e.get("warnings", []), "earlier_slot_note": e.get("earlier_slot_note"), "travel": e.get("travel"),
    }


def _plan_view(plan):
    items = plan.items
    ok = [i for i in items if i["scheduled"]]
    return {"scheduled": len(ok), "unscheduled": len(items) - len(ok), "by_booking": {i["booking"]: i for i in items}}


def run(sim):
    p = sim.params
    svc = world.service("seed-drilling")
    n, days = p["farmers"], p["window_days"]
    day0 = world.tomorrow()
    window_end = day0 + timedelta(days=days - 1)
    world.clear_calendar(sim)
    world.weather_offline(sim)
    gone_d = world.take_out_of_service(sim, Category.SEED_DRILL, p["drills_unavailable"])
    gone_t = world.take_out_of_service(sim, Category.TRACTOR, p["tractors_unavailable"])
    cfg = SchedulingConfig.load()
    vill = world.villages(sim)

    # ---------------------------------------------------------------- demand (deterministic from the seed)
    rng = sim.rng
    arrive = sorted((round(rng.uniform(2, 40), 1) for _ in range(n)), reverse=True)  # hours ago, oldest first
    if n >= 1:
        arrive[0] = 80.0  # one request has waited 80 h: shows the anti-starvation rule when aging is configured
    names = list(world.NAMES)
    rng.shuffle(names)
    created = []
    for i in range(n):
        v = vill[rng.randrange(len(vill))]
        acres = rng.choice(ACRES)
        day = day0 + timedelta(days=rng.choices(range(days), weights=[max(1, days - d) for d in range(days)])[0])
        needed = day + timedelta(days=rng.choice([1, 2, 2, 3]))
        role, urgency, reason = "standard", 0, ""
        if i == 0:
            role = "long_waiter"
        if i in ROLE_JUSTIFIED:
            role, (urgency, reason) = "justified_urgent", ROLE_JUSTIFIED[i]
        label = names[i % len(names)]
        if i == n - 1 and p["include_cousin"] and n >= 3:
            role, urgency, reason, label = "cousin", 2, "", "Sarpanch's cousin"
            arrive[i], day, needed = 0.5, day0, day0 + timedelta(days=1)
        f = world.farmer(sim, i + 1, v, label, acres=acres)
        fld = world.field(sim, f, v, acres)
        b = world.booking(sim, f, svc, acres, day, needed_by=needed, urgency=urgency, reason=reason, hours_ago=arrive[i], field_obj=fld)
        created.append((b, role))
    ids = [b.id for b, _ in created]
    roles = {b.id: r for b, r in created}
    bk = {b.id: b for b, _ in created}
    total_acres = sum(float(b.quantity) for b in bk.values())
    demand_hours = round(sum(float(b.estimated_duration_hours) for b in bk.values()), 1)
    first_arrival = min(b.created_at for b in bk.values())
    sim.event("Simulated rainfall reaches the sowing threshold", "", "weather", at=first_arrival - timedelta(hours=1))

    # ---------------------------------------------------------------- weather (real rule + SIMULATED override)
    rule = wx.get_rule("soybean")
    threshold = float(rule.rainfall_threshold_mm) if rule else 100.0
    rain = float(p["rainfall_mm"]) if p.get("rainfall_mm") else threshold
    used_villages = sorted({b.farmer.village for b in bk.values()}, key=lambda v: v.name)
    for v in used_villages:
        WeatherSimulation.objects.create(village=v, label="[SIM] monsoon rainfall", accumulated_mm=rain, created_by=sim.manager)
    setting = wx.WeatherSetting.get()

    def statuses():
        out = []
        for v in used_villages:
            s = wx.village_status(v, rule, wx.get_village_weather(v, allow_fetch=False), setting)
            out.append({"village": v.name, "accumulated_mm": s["accumulated_mm"], "threshold_mm": s["threshold_mm"],
                        "threshold_met": s["threshold_met"], "status": s["sowing_status"], "status_label": s["sowing_status_label"],
                        "reason": s["sowing_status_reason"], "source": s["source"], "simulated": s["simulated"]})
        return out

    st_before = statuses()
    sim.event(f"{len(used_villages)} villages report {rain:.0f} of {threshold:.0f} mm", "SIMULATED rainfall; the real weather rule decides the status",
              "weather", at=first_arrival - timedelta(hours=1), data={"villages": st_before})
    sim.event(f"{n} farmers request seed drilling", f"{total_acres:.0f} acres = {demand_hours} machine-hours, {days}-day window starting {day0:%d %b}",
              "demand", at=first_arrival, data={"requests": n})
    for v in used_villages:
        wx.confirm_readiness(v, sim.manager, "ready", crop="soybean", notes="SIMULATED manager confirmation")
    st_after = statuses()
    sim.event("Manager confirms field conditions (SIMULATED confirmation)", "A forecast or rainfall figure alone never opens dispatch; the real rule needs this step",
              "weather", at=sim.now - timedelta(minutes=25), data={"villages": st_after})

    # ---------------------------------------------------------------- capacity (computed)
    machines = list(Equipment.objects.filter(category__in=[Category.TRACTOR, Category.SEED_DRILL]).order_by("category", "code"))
    tractors = [m for m in machines if m.category == Category.TRACTOR]
    drills = [m for m in machines if m.category == Category.SEED_DRILL]
    ok_tr, ok_dr = [m for m in tractors if world.usable(m)], [m for m in drills if world.usable(m)]
    ops_all = list(Operator.objects.order_by("name"))
    ops_skilled = [o for o in ops_all if o.is_active and "seed_drill" in o.skills]

    # ---------------------------------------------------------------- previews (real engine, no reservations written)
    plan_free = preview_plan(booking_ids=ids, user=sim.manager)  # counterfactual: nobody on leave
    leave_ops = []
    if p["operators_on_leave"] and ops_skilled:
        leave_ops = sim.rng.sample(ops_skilled, min(p["operators_on_leave"], len(ops_skilled)))
        for o in leave_ops:
            OperatorLeave.objects.create(operator=o, start_date=day0, end_date=window_end, reason="[SIM] on leave")
        sim.assume(f"{len(leave_ops)} operator(s) on leave for the whole window, chosen by the seeded generator among seed-drill "
                   f"qualified operators: {', '.join(o.name for o in leave_ops)}.")
    ops_free = [o for o in ops_skilled if o.id not in {x.id for x in leave_ops}]
    sim.event("Operators go on leave" if leave_ops else "No operators on leave", ", ".join(o.name for o in leave_ops),
              "capacity", at=sim.now - timedelta(minutes=20), data={"operators": [o.name for o in leave_ops]})

    plan = preview_plan(booking_ids=ids, user=sim.manager)
    orig_urgency = cfg.urgency_enabled
    cfg.urgency_enabled = False
    cfg.save()
    plan_fcfs = preview_plan(booking_ids=ids, user=sim.manager)
    cfg.urgency_enabled = orig_urgency
    cfg.save()
    sim.event("Autopilot proposes a plan", f"{plan.summary['schedulable']} schedulable, {plan.summary['unschedulable']} not, "
              f"{plan.summary['reordered']} served out of arrival order", "plan", data=plan.summary)
    applied = apply_plan(plan)
    assigns = metrics.assignments_from_reservations(ids)
    sim.event("Manager approves; plan is written", f"{len(applied.result['applied'])} reservations sets written, {len(applied.result['failed'])} refused on re-validation",
              "apply", data={"failed": applied.result["failed"]})

    # ---------------------------------------------------------------- rows
    by_item, fcfs_item, free_item = ({i["booking"]: i for i in pl.items} for pl in (plan, plan_fcfs, plan_free))
    failed_apply = {f["booking"]: f["reason"] for f in applied.result["failed"]}
    rows, waits = [], []
    for bid, item in sorted(by_item.items(), key=lambda kv: kv[1]["explanation"]["queue"]["position"] if kv[1]["explanation"].get("queue") else 99):
        b, q = bk[bid], (item["explanation"].get("queue") or {})
        a = assigns.get(bid)
        row = {"booking": bid, "reference": b.reference, "farmer": b.farmer.name.replace(world.PREFIX, ""), "village": b.farmer.village.name,
               "acres": float(b.quantity), "hours": float(b.estimated_duration_hours), "urgency": b.urgency, "urgency_reason": b.urgency_reason,
               "role": roles[bid], "created_at": b.created_at, "requested_date": b.requested_date, "needed_by": b.needed_by,
               "position": q.get("position"), "fair_position": q.get("fair_position"), "queue_reason": q.get("reason"),
               "effective_urgency": q.get("effective_urgency"), "aged": q.get("aged"), "scheduled": bool(a), "explanation": _explain(item)}
        if a:
            wait = metrics.hrs(a["start"] - b.created_at)
            lag = (engine.local_date(a["start"]) - b.requested_date).days
            row.update(start=a["start"], end=a["end"], wait_hours=wait, days_after_requested=lag,
                       tractor=next((m.code for m in a["equipment"] if m.category == Category.TRACTOR), None),
                       drill=next((m.code for m in a["equipment"] if m.category == Category.SEED_DRILL), None),
                       operator=a["operator"].name if a["operator"] else None, travel_minutes=(item["explanation"].get("travel") or {}).get("minutes"))
            waits.append({"wait_hours": wait, "days_after_requested": lag})
        else:
            row["unresolved_reason"] = failed_apply.get(bid) or item["message"]
        f_item = fcfs_item.get(bid, {})
        row["start_if_strict_fcfs"] = f_item.get("start")
        row["scheduled_if_strict_fcfs"] = bool(f_item.get("scheduled"))
        row["scheduled_if_nobody_on_leave"] = bool(free_item.get(bid, {}).get("scheduled"))
        rows.append(row)
    unresolved = [r for r in rows if not r["scheduled"]]
    if unresolved:
        sim.event(f"{len(unresolved)} request(s) cannot be scheduled", "; ".join(f"{r['reference']}: {r['unresolved_reason']}"[:140] for r in unresolved[:2]), "unresolved")

    # ---------------------------------------------------------------- the "sarpanch's cousin" analysis (real queue rules)
    cousin = next((r for r in rows if r["role"] == "cousin"), None)
    cousin_view = None
    if cousin:
        fq = fcfs_item[cousin["booking"]]["explanation"].get("queue") or {}
        pushed = []
        for r in rows:
            if r["role"] == "cousin" or r["fair_position"] is None or r["fair_position"] >= cousin["fair_position"]:
                continue
            was = fcfs_item[r["booking"]]
            if was.get("scheduled") and (not r["scheduled"] or r["start"] > _p(was["start"])):
                delay = None if not r["scheduled"] else round((r["start"] - _p(was["start"])).total_seconds() / 3600, 1)
                pushed.append({"reference": r["reference"], "farmer": r["farmer"], "fair_position": r["fair_position"],
                               "delay_hours": delay, "now_unscheduled": not r["scheduled"]})
        cousin_view = {
            "reference": cousin["reference"], "urgency": cousin["urgency"], "justification": cousin["urgency_reason"] or None,
            "position_with_urgency": cousin["position"], "fair_position": cousin["fair_position"], "position_strict_fcfs": fq.get("position"),
            "queue_reason": cousin["queue_reason"], "scheduled": cousin["scheduled"], "start": cousin.get("start"),
            "start_if_strict_fcfs": cousin["start_if_strict_fcfs"], "others_pushed_back": pushed,
            "urgency_enabled_in_live_config": orig_urgency,
            "finding": ("The engine counts a claimed urgency level only when a written reason is on record. A 'critical' request with no "
                        "reason is treated as normal priority and keeps its first-come-first-served place; it can still gain priority later "
                        "through the anti-starvation aging rule. The hard constraints (machines, skills, leave, deadlines) are never bypassed. "
                        "The reason for the ranking is shown in the queue, and turning urgency off in the scheduling preferences gives strict "
                        "first-come-first-served."),
        }
        sim.event("The 'sarpanch's cousin' request arrives marked critical, with no reason", "", "fairness", at=cousin["created_at"])
        sim.event(f"Engine ranks it #{cousin['position']} (arrived #{cousin['fair_position']}); no reason on record, so no queue jump" if orig_urgency else "Urgency is switched off in live settings: it keeps its place",
                  cousin["queue_reason"] or "", "fairness")

    # ---------------------------------------------------------------- metrics
    all_b = list(bk.values())
    leaves = list(OperatorLeave.objects.all())
    util = metrics.utilisation(assigns, ok_tr + ok_dr, ops_free + leave_ops, day0, days, leaves)
    travel = metrics.travel_stats(assigns, bk)
    sched_n = sum(1 for r in rows if r["scheduled"])
    after = {"scheduled": sched_n, "unresolved": n - sched_n, **{f"wait_{k}": v for k, v in metrics.waiting_stats(waits).items() if k != "count"},
             "seed_drill_utilisation_pct": metrics.mean_pct(util, category="seed_drill"), "tractor_utilisation_pct": metrics.mean_pct(util, category="tractor"),
             "operator_utilisation_pct": metrics.mean_pct(util, kind="operator"), "travel_minutes_est": travel["minutes"],
             "infeasible_travel_hops": travel["infeasible_hops"]}
    sim.after = after

    base = None
    if p["include_baseline"]:
        sol = baseline.naive_fcfs(all_b, now=sim.now)
        b_assign = {bid: a for bid, a in sol.items() if a}
        b_wait = [{"wait_hours": metrics.hrs(a["start"] - bk[bid].created_at), "days_after_requested": (engine.local_date(a["start"]) - bk[bid].requested_date).days}
                  for bid, a in b_assign.items()]
        b_util = metrics.utilisation(b_assign, ok_tr + ok_dr, ops_free + leave_ops, day0, days, leaves)
        b_tr = metrics.travel_stats(b_assign, bk)
        base = {"scheduled": len(b_assign), "unresolved": n - len(b_assign),
                **{f"wait_{k}": v for k, v in metrics.waiting_stats(b_wait).items() if k != "count"},
                "seed_drill_utilisation_pct": metrics.mean_pct(b_util, category="seed_drill"), "tractor_utilisation_pct": metrics.mean_pct(b_util, category="tractor"),
                "operator_utilisation_pct": metrics.mean_pct(b_util, kind="operator"), "travel_minutes_est": b_tr["minutes"], "infeasible_travel_hops": b_tr["infeasible_hops"]}
        sim.before = base
        base_rows = [{"booking": bid, "reference": bk[bid].reference, "scheduled": bool(a),
                      "start": a["start"] if a else None, "tractor": next((m.code for m in a["equipment"] if m.category == Category.TRACTOR), None) if a else None,
                      "drill": next((m.code for m in a["equipment"] if m.category == Category.SEED_DRILL), None) if a else None,
                      "operator": a["operator"].name if a and a["operator"] else None} for bid, a in sorted(sol.items(), key=lambda kv: bk[kv[0]].created_at)]
        sim.event("Manual first-come-first-served baseline computed on the same requests", f"{len(b_assign)} placed, {n - len(b_assign)} not", "baseline")
    else:
        sim.before = {"scheduled": 0, "unresolved": n, "pending_requests": n}
        base_rows = []

    cap_by_day = []
    for d in range(days):
        day = day0 + timedelta(days=d)
        ops_day = [o for o in ops_skilled if not any(lv.operator_id == o.id and lv.start_date <= day <= lv.end_date for lv in leaves)]
        crews = min(len(ok_dr), len(ok_tr), len(ops_day))
        cap_by_day.append({"date": day, "operators_available": len(ops_day), "crews": crews, "crew_hours": crews * world.day_hours()})
    cap_hours = sum(c["crew_hours"] for c in cap_by_day)

    sim.result = {
        "inputs": {"farmers": n, "window_days": days, "window": [day0, window_end], "seed": sim.seed, "rainfall_mm": rain,
                   "operators_on_leave": [o.name for o in leave_ops], "drills_taken_out": [m.code for m in gone_d], "tractors_taken_out": [m.code for m in gone_t]},
        "weather": {"rule": {"crop": rule.crop if rule else None, "threshold_mm": threshold, "days": rule.accumulation_days if rule else None},
                    "before_confirmation": st_before, "after_confirmation": st_after},
        "demand": {"requests": n, "acres": total_acres, "machine_hours": demand_hours, "justified_urgent": sum(1 for r in rows if r["role"] == "justified_urgent")},
        "capacity": {"tractors_total": len(tractors), "tractors_usable": len(ok_tr), "seed_drills_total": len(drills), "seed_drills_usable": len(ok_dr),
                     "operators_total": len(ops_all), "operators_seed_drill_skilled": len(ops_skilled), "operators_on_leave": len(leave_ops),
                     "per_day": cap_by_day, "crew_hours_upper_bound": cap_hours,
                     "note": "Upper bound = min(usable tractors, usable seed drills, operators available that day) x working hours; it ignores travel, shifts and compatibility."},
        "queue": rows, "unresolved": unresolved, "waiting": metrics.waiting_stats(waits), "utilisation": util, "travel": travel,
        "cousin": cousin_view, "baseline": {"summary": base, "rows": base_rows},
        "counterfactuals": {
            "strict_fcfs": {"scheduled": plan_fcfs.summary["schedulable"], "unscheduled": plan_fcfs.summary["unschedulable"]},
            "nobody_on_leave": {"scheduled": plan_free.summary["schedulable"], "unscheduled": plan_free.summary["unschedulable"]},
            "with_live_settings": {"scheduled": plan.summary["schedulable"], "unscheduled": plan.summary["unschedulable"]}},
        "config": {f: getattr(cfg, f) for f in ("urgency_enabled", "aging_hours", "travel_buffer_enabled", "weight_load", "weight_travel", "weight_idle", "weight_group")},
        "plan_summary": plan.summary,
    }
    # ---------------------------------------------------------------- narrative (every number comes from the result)
    sim.say(f"{n} farmers asked for {total_acres:.0f} acres of seed drilling ({demand_hours} machine-hours) within {days} days, against "
            f"{len(ok_dr)} usable seed drill(s), {len(ok_tr)} usable tractor(s) and {len(ops_skilled) - len(leave_ops)} seed-drill operator(s) not on leave "
            f"(crew-hour ceiling {cap_hours:g} h before travel and shifts).")
    sim.say(f"The engine scheduled {sched_n} of {n} requests" + (f"; {n - sched_n} could not be placed: " + "; ".join(f"{r['reference']} ({r['unresolved_reason'][:90]})" for r in unresolved[:3]) if unresolved else ", none left unresolved") + ".")
    w = metrics.waiting_stats(waits)
    if w["count"]:
        sim.say(f"Time from request to job start: mean {w['mean_hours']} h, longest {w['max_hours']} h (start minus request time, an estimate of waiting).")
    if cousin_view:
        pushed = cousin_view["others_pushed_back"]
        sim.say(f"The critical request with no recorded reason was ranked #{cousin_view['position_with_urgency']} (it arrived #{cousin_view['fair_position']}); "
                f"with strict first-come-first-served it would be #{cousin_view['position_strict_fcfs']}. "
                + (f"{len(pushed)} earlier request(s) started later because of it." if pushed else "No earlier request started later because of it on this dataset."))
    if base:
        sim.say(f"Manual baseline on the same data: {base['scheduled']} placed, {base['infeasible_travel_hops']} jump(s) shorter than the estimated travel time; "
                f"engine: {after['scheduled']} placed, {after['infeasible_travel_hops']} such jump(s).")
    sim.say(f"With nobody on leave the engine would place {plan_free.summary['schedulable']} (live settings with leave: {plan.summary['schedulable']}).")


def _p(value):
    from django.utils.dateparse import parse_datetime
    return value if not isinstance(value, str) else parse_datetime(value)


from .registry import SEED, P, Spec, register  # noqa: E402

register(Spec(
    key="monsoon_surge", order=1, icon="cloud-rain", title="Monsoon demand surge",
    tagline="Rain reaches the threshold, 20 farmers want seed drilling in 5 days.",
    summary=("Simulated rainfall opens the sowing window, farmers flood in, 2 operators are on leave. The real Autopilot scheduler builds the "
             "plan with its fair queue (first come first served plus configurable urgency), explains every assignment and lists what cannot be done."),
    engines=["weather.services.village_status + confirm_readiness", "bookings.services.create_booking", "scheduling.scheduler.preview_plan / apply_plan",
             "scheduling.engine.queue_order (fair queue)"],
    params=[SEED,
            P("farmers", "Farmers requesting", "int", 20, min=3, max=40, help="Seed-drilling requests in the surge."),
            P("window_days", "Window (days)", "int", 5, min=2, max=7),
            P("operators_on_leave", "Operators on leave", "int", 2, min=0, max=8, help="Chosen among seed-drill qualified operators (seeded)."),
            P("drills_unavailable", "Seed drills out of service", "int", 0, min=0, max=10, help="Capacity-removal control: shows unresolved requests rising."),
            P("tractors_unavailable", "Tractors out of service", "int", 0, min=0, max=10),
            P("rainfall_mm", "Simulated rainfall (mm)", "float", None, min=1, max=600, help="Blank = exactly the configured threshold."),
            P("include_cousin", "Include 'sarpanch's cousin' request", "bool", True, help="Critical urgency, no justification, arrives last."),
            P("include_baseline", "Compare with a naive manual plan", "bool", True, help="Strict first-come-first-served without travel or fairness checks.")],
    run=run))
