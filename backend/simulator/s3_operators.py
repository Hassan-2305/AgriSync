"""
Scenario 3 - Operator shortage.

REAL code used: scheduling.scheduler.preview_plan / apply_plan (the original schedule), scheduling.engine.Context.decide (re-planning with the
same hard rules, including OperatorLeave), scheduling.scheduler.reschedule_booking (writes the validated move atomically).
"""
from collections import defaultdict
from datetime import timedelta

from bookings.models import Booking
from equipment.models import Operator
from scheduling import engine
from scheduling.models import OperatorLeave, Reservation
from scheduling.scheduler import apply_plan, preview_plan, reschedule_booking

from . import metrics, world
from .registry import SEED, P, Spec, register

ACRES = [6, 8, 10, 12]
HOURS = [3, 4, 5, 6]


def _loads(assigns):
    out = defaultdict(float)
    for a in assigns.values():
        if a["operator"] is not None:
            out[a["operator"].name] += (a["end"] - a["start"]).total_seconds() / 3600
    return {k: round(v, 1) for k, v in sorted(out.items())}


def run(sim):
    p = sim.params
    rot, seed_svc = world.service("tractor-rotavator"), world.service("seed-drilling")
    world.clear_calendar(sim)
    world.weather_offline(sim)
    vill = world.villages(sim)
    day0 = world.tomorrow()
    rng = sim.rng
    created = []
    for i in range(p["bookings"]):
        v = vill[rng.randrange(len(vill))]
        use_seed = rng.random() < 0.5
        svc, qty = (seed_svc, rng.choice(ACRES)) if use_seed else (rot, rng.choice(HOURS))
        f = world.farmer(sim, i + 1, v, acres=qty)
        day = day0 + timedelta(days=rng.choice([0, 0, 1, 1, 2][: max(1, min(5, p["days"] + 2))]))
        b = world.booking(sim, f, svc, qty, day, needed_by=day + timedelta(days=rng.choice([2, 3])), hours_ago=rng.uniform(4, 40),
                          field_obj=world.field(sim, f, v, qty if use_seed else 4))
        created.append(b)
    ids = [b.id for b in created]
    bk = {b.id: b for b in created}
    plan = preview_plan(booking_ids=ids, user=sim.manager)
    apply_plan(plan)
    sim.event(f"{len(ids)} jobs are scheduled", f"{plan.summary['schedulable']} placed by the engine", "plan", data=plan.summary)
    before = metrics.assignments_from_reservations(ids)
    load_before = _loads(before)

    # who is lost: the operators holding the most hours (ties by name) - the hardest case, chosen by the data not by hand
    ranked = sorted(load_before.items(), key=lambda kv: (-kv[1], kv[0]))
    out_names = [name for name, _ in ranked[: p["operators_out"]]]
    out_ops = list(Operator.objects.filter(name__in=out_names).order_by("name"))
    out_ids = {o.id for o in out_ops}
    leave_end = day0 + timedelta(days=p["days"] - 1)
    for o in out_ops:
        OperatorLeave.objects.create(operator=o, start_date=day0, end_date=leave_end, reason="[SIM] unavailable")
    sim.assume(f"Operators made unavailable: the {len(out_ops)} qualified operator(s) holding the most scheduled hours ({', '.join(out_names)}), "
               f"from {day0:%d %b} to {leave_end:%d %b}.")
    sim.event(f"{len(out_ops)} operators become unavailable", ", ".join(out_names), "shortage", data={"operators": out_names})

    affected = []
    for bid, a in before.items():
        if a["operator"] is not None and a["operator"].id in out_ids and day0 <= engine.local_date(a["start"]) <= leave_end:
            affected.append(bid)
    affected.sort(key=lambda b: (before[b]["start"], b))
    sim.event(f"{len(affected)} scheduled job(s) lose their operator", ", ".join(bk[b].reference for b in affected), "impact", data={"count": len(affected)})

    rows = []
    for bid in affected:
        b = Booking.objects.select_related("service", "farmer__village", "field__village").get(pk=bid)
        old = before[bid]
        ctx = engine.Context(exclude_booking_ids=[bid])
        same = ctx.decide(b, fixed_start=old["start"])
        decision, strategy = same, "operator swapped, same time"
        if not same.ok:
            # earliest slot that is NOT before the original start (in-memory copy of the request; nothing saved)
            b.requested_date, b.preferred_time = engine.local_date(old["start"]), engine.timezone.localtime(old["start"]).time()
            decision, strategy = ctx.decide(b), "moved to a later slot"
        row = {"booking": bid, "reference": b.reference, "farmer": b.farmer.name.replace(world.PREFIX, ""), "village": b.farmer.village.name,
               "service": b.service.name, "original_start": old["start"], "original_end": old["end"],
               "original_operator": old["operator"].name, "original_machines": [m.code for m in old["equipment"]],
               "why_affected": f"{old['operator'].name} is unavailable {day0:%d %b}-{leave_end:%d %b}."}
        if decision.ok:
            pl = decision.plan
            try:
                reschedule_booking(b, start=pl.start, equipment_ids=[m.id for m in pl.equipment], operator_id=pl.operator.id)
                applied, apply_msg = True, ""
            except Exception as exc:  # noqa: BLE001 - reported per job, never hidden
                applied, apply_msg = False, getattr(exc, "message", str(exc))
            ex = decision.explanation
            alternatives = [x["name"] for x in ex.get("excluded", []) if x["kind"] == "operator" and x["code"] == "ranked_lower"]
            row.update(outcome="recovered" if applied else "unresolved", strategy=strategy, new_start=pl.start, new_end=pl.end,
                       new_operator=pl.operator.name, new_machines=[m.code for m in pl.equipment],
                       delay_minutes=max(0, int((pl.start - old["start"]).total_seconds() // 60)), apply_error=apply_msg,
                       other_free_operators=alternatives, reasons=ex.get("reasons_selected", []),
                       blocked_operators=[x["reason"] for x in ex.get("excluded", []) if x["kind"] == "operator" and x["code"] in ("on_leave", "booked", "off_shift", "no_skill")][:6])
        else:
            row.update(outcome="unresolved", strategy="none", delay_minutes=None, reasons=[decision.message],
                       blocked_operators=[x["reason"] for x in decision.explanation.get("excluded", []) if x["kind"] == "operator"][:6])
        rows.append(row)
        sim.event(f"{b.reference}: " + ("operator replaced" if row["outcome"] == "recovered" else "no feasible replacement"),
                  (f"{row['original_operator']} -> {row['new_operator']}, " + (f"+{row['delay_minutes']} min" if row["delay_minutes"] else "same time")) if row["outcome"] == "recovered" else decision.message[:120],
                  "recover" if row["outcome"] == "recovered" else "unresolved")

    after = metrics.assignments_from_reservations(ids)
    leaves = list(OperatorLeave.objects.all())
    still_bad = [bid for bid, a in after.items() if a["operator"] is not None and a["operator"].id in out_ids and day0 <= engine.local_date(a["start"]) <= leave_end]
    rec = [r for r in rows if r["outcome"] == "recovered"]
    delays = [r["delay_minutes"] for r in rec]
    sim.before = {"jobs_scheduled": len(before), "jobs_with_unavailable_operator": len(affected), "operator_hours": load_before}
    sim.after = {"jobs_scheduled": len(after), "jobs_with_unavailable_operator": len(still_bad), "jobs_recovered": len(rec),
                 "jobs_unresolved": len(rows) - len(rec), "total_delay_minutes": sum(delays), "max_delay_minutes": max(delays, default=0),
                 "operator_hours": _loads(after)}
    sim.result = {
        "inputs": {"bookings": p["bookings"], "days": p["days"], "operators_out": out_names, "window": [day0, leave_end], "seed": sim.seed},
        "affected": rows, "operators": {"before_hours": load_before, "after_hours": _loads(after), "unavailable": out_names},
        "schedule_before": [{"reference": bk[b].reference, "start": a["start"], "end": a["end"], "operator": a["operator"].name if a["operator"] else None,
                             "machines": [m.code for m in a["equipment"]]} for b, a in sorted(before.items(), key=lambda kv: kv[1]["start"])],
        "schedule_after": [{"reference": bk[b].reference, "start": a["start"], "end": a["end"], "operator": a["operator"].name if a["operator"] else None,
                            "machines": [m.code for m in a["equipment"]]} for b, a in sorted(after.items(), key=lambda kv: kv[1]["start"])],
    }
    sim.say(f"{len(out_ops)} operators ({', '.join(out_names)}) were unavailable; {len(affected)} of {len(before)} scheduled jobs depended on them.")
    sim.say(f"The engine re-planned with the same hard rules: {len(rec)} recovered (total delay {sum(delays)} min), {len(rows) - len(rec)} unresolved. "
            f"Jobs still assigned to an unavailable operator afterwards: {len(still_bad)}.")
    for r in rows:
        if r["outcome"] == "recovered":
            sim.say(f"{r['reference']}: {r['original_operator']} replaced by {r['new_operator']} ({r['strategy']}"
                    + (f", {r['delay_minutes']} min later" if r["delay_minutes"] else "") + ").")
        else:
            sim.say(f"{r['reference']}: no feasible replacement - {r['reasons'][0][:140]}")


register(Spec(
    key="operator_shortage", order=3, icon="users", title="Operator shortage",
    tagline="Two busy operators are suddenly unavailable.",
    summary=("Two operators who hold the most scheduled hours become unavailable. The real scheduling engine re-plans each affected job under the "
             "same hard rules (skills, shifts, leave, travel, no double booking) and recommends a replacement at the same time, or the next feasible slot."),
    engines=["scheduling.scheduler.preview_plan / apply_plan", "scheduling.engine.Context.decide (leave-aware)", "scheduling.scheduler.reschedule_booking"],
    params=[SEED,
            P("bookings", "Jobs scheduled", "int", 14, min=4, max=30),
            P("operators_out", "Operators unavailable", "int", 2, min=1, max=6),
            P("days", "Days unavailable", "int", 2, min=1, max=5)],
    run=run))
