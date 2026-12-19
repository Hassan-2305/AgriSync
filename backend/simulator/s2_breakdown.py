"""
Scenario 2 - Machine breakdown during harvest.

REAL code used: scheduling.scheduler.preview_plan / apply_plan (the upcoming jobs), fleet.services.report_breakdown,
fleet.recovery.build_proposal and approve_proposal (which bills the finished part of the in-progress job through
bookings.services.complete_booking and books the remainder as a continuation booking).
"""
from datetime import timedelta

from bookings.models import Booking
from bookings.services import start_booking
from equipment.models import Category, Equipment, Operator
from fleet import recovery
from fleet.models import RecoveryItem
from fleet.services import report_breakdown
from scheduling import engine
from scheduling.models import Reservation
from scheduling.scheduler import apply_plan, preview_plan

from . import metrics, world
from .registry import SEED, P, Spec, register

ACRES = [6, 8, 9, 10, 12, 7, 11]


def _assignment_text(a):
    if not a:
        return None
    eq = ", ".join(m["code"] for m in a.get("equipment", []))
    op = (a.get("operator") or {}).get("name")
    return f"{eq}" + (f" + {op}" if op else "")


def run(sim):
    p = sim.params
    svc = world.service("combine-harvesting")
    world.clear_calendar(sim)
    world.weather_offline(sim)
    combines = list(Equipment.objects.filter(category=Category.COMBINE).order_by("code"))
    if not combines:
        from config.exceptions import BusinessError
        raise BusinessError("No combine harvester exists in the fleet.", code="fleet_missing")
    if p["spare_available"]:
        lifted = []
        for m in combines:
            was = f"{m.code} (was {m.get_status_display().lower()}"
            changed = False
            if m.status != Equipment.Status.AVAILABLE:
                m.status, changed = Equipment.Status.AVAILABLE, True
            if not world.usable(m) and m.mandatory_service_block:
                m.mandatory_service_block, changed = False, True
                was += ", service-overdue block lifted"
            if changed:
                m.save(update_fields=["status", "mandatory_service_block"])
                lifted.append(was + ")")
        if lifted:
            sim.assume("Control 'assume the other combine is serviceable' is ON: " + ", ".join(lifted) + ". Untick it to see the live fleet rules decide.")
    usable = [m for m in combines if world.usable(m)]
    if not usable:
        from config.exceptions import BusinessError
        raise BusinessError("No combine harvester is usable (live status / service rules); tick 'spare combine in service' to assume one is.", code="fleet_missing")
    target = usable[0]
    vill = world.villages(sim)
    day0 = world.tomorrow()
    rng = sim.rng
    ops = [o for o in Operator.objects.filter(is_active=True).order_by("name") if "combine_harvester" in o.skills]
    if not ops:
        from config.exceptions import BusinessError
        raise BusinessError("No active operator with combine-harvester skill exists.", code="fleet_missing")

    # ---- the job already running on the machine (setup, labelled): its finished part is billed by the recovery engine
    ids, kinds = [], {}
    n = p["bookings"]
    active = None
    if p["active_job"]:
        v = vill[rng.randrange(len(vill))]
        f = world.farmer(sim, 900, v, "Harvest farmer (in progress)", acres=9)
        active = world.booking(sim, f, svc, 9, sim.now.date(), hours_ago=30, field_obj=world.field(sim, f, v, 9))
        start = sim.now - timedelta(hours=2)
        end = start + timedelta(hours=float(active.estimated_duration_hours))
        world.place_job(active, [target], ops[0], start, end)
        start_booking(active)
        Booking.objects.filter(pk=active.pk).update(started_at=start)
        sim.assume(f"The in-progress job {active.reference} is set up directly (started 2 h ago on {target.code}); the scheduler does not create it.")
        kinds[active.id] = "in_progress"

    created = []
    for i in range(n):
        v = vill[rng.randrange(len(vill))]
        acres = rng.choice(ACRES)
        f = world.farmer(sim, i + 1, v, acres=acres)
        day = day0 + timedelta(days=rng.choice([0, 0, 1, 1, 2]))
        b = world.booking(sim, f, svc, acres, day, needed_by=day + timedelta(days=rng.choice([2, 3, 3])), hours_ago=rng.uniform(5, 40),
                          field_obj=world.field(sim, f, v, acres))
        created.append(b)
        kinds[b.id] = "upcoming"
    ids = [b.id for b in created]
    sim.event(f"{n} harvest bookings are waiting for a combine", f"{len(usable)} usable combine(s) in the live fleet", "demand")
    plan = preview_plan(booking_ids=ids, user=sim.manager)
    apply_plan(plan)
    sim.event("Schedule approved: harvest jobs are planned", f"{plan.summary['schedulable']} of {n} placed", "plan", data=plan.summary)

    all_ids = ids + ([active.id] if active else [])
    bk = {b.id: b for b in Booking.objects.filter(id__in=all_ids).select_related("farmer__village", "service", "field__village")}
    before = metrics.assignments_from_reservations(all_ids)

    def load_on(machine, assigns):
        return round(sum((a["end"] - a["start"]).total_seconds() / 3600 for a in assigns.values() if any(m.id == machine.id for m in a["equipment"])), 1)

    held = {m.id: sum(1 for a in before.values() if any(x.id == m.id for x in a["equipment"])) for m in combines}
    sim.before = {"jobs_on_broken_machine": held.get(target.id, 0), "machine_hours_on_broken_machine": load_on(target, before),
                  "bookings_total": len(all_ids), "machine_status": target.status}

    # ---- breakdown (real service)
    broken_at = sim.now
    sim.event(f"{target.code} {target.name} breaks down", "Reported with the real breakdown service", "breakdown", at=broken_at)
    result = report_breakdown(target.id, sim.manager, p["description"], p["severity"])
    incident, affected = result
    sim.event(f"{len(affected)} booking(s) lose the machine", ", ".join(f"{a['booking'].reference} ({a['phase']})" for a in affected), "impact", data={"count": len(affected)})
    proposal = recovery.build_proposal(incident, created_by=sim.manager)
    items = list(proposal.items.select_related("booking__farmer").order_by("id"))
    sim.event("Recovery engine builds a proposal (nothing is changed yet)", f"{proposal.summary['recoverable']} recoverable, {proposal.summary['unresolved']} unresolved",
              "plan", data=proposal.summary)
    prop_snapshot = [_item(i) for i in items]
    approved = recovery.approve_proposal(proposal, by=sim.manager)
    items = list(approved.items.select_related("booking__farmer", "continuation_booking").order_by("id"))
    sim.event("Manager approves the proposal", f"{approved.apply_report.get('applied', 0)} applied, {approved.apply_report.get('failed', 0)} failed, {approved.apply_report.get('skipped', 0)} skipped",
              "apply", data=approved.apply_report)

    after_ids = all_ids + [i.continuation_booking_id for i in items if i.continuation_booking_id]
    after = metrics.assignments_from_reservations(after_ids)
    target.refresh_from_db()
    rows = []
    for it in items:
        b = bk.get(it.booking_id) or it.booking
        row = _item(it)
        row.update(reference=b.reference, farmer=b.farmer.name.replace(world.PREFIX, ""), village=b.farmer.village.name, quantity=float(b.quantity),
                   service_unit=b.service.billing_unit, created_as=kinds.get(it.booking_id), apply_status=it.apply_status, apply_message=it.apply_message,
                   continuation=it.continuation_booking.reference if it.continuation_booking_id else None,
                   continuation_start=after[it.continuation_booking_id]["start"] if it.continuation_booking_id and it.continuation_booking_id in after else None,
                   after_start=(it.replacement or {}).get("start"), after_assignment=_assignment_text(it.replacement))
        row["before_assignment"] = _assignment_text(it.original)
        rows.append(row)
    # replacement options per affected booking: every other combine and the engine's own reason lines (from the stored proposal)
    from finance.models import Invoice
    invoices = [{"reference": inv.reference, "booking": inv.booking.reference, "base_amount": inv.base_amount, "total": inv.total_amount,
                 "quantity": inv.booking.actual_quantity} for inv in Invoice.objects.filter(booking_id__in=all_ids).select_related("booking")]
    rec = [r for r in rows if r["outcome"] == "recoverable"]
    unres = [r for r in rows if r["outcome"] != "recoverable"]
    delays = [r["delay_minutes"] or 0 for r in rec]
    sim.after = {"jobs_recovered": len(rec), "jobs_unresolved": len(unres), "total_delay_minutes": sum(delays), "max_delay_minutes": max(delays, default=0),
                 "machine_status": target.status, "billed_for_work_done": float(sum(i["base_amount"] for i in invoices)) if invoices else 0}
    sim.before["jobs_at_risk"] = len(rows)
    sim.event("Farmers are told (drafts only, nothing is sent)", f"{len(rows)} message draft(s) prepared", "notify")
    sim.result = {
        "machine": {"code": target.code, "name": target.name, "status_before": "available", "status_after": target.status},
        "inputs": {"bookings": n, "severity": p["severity"], "spare_available": p["spare_available"], "seed": sim.seed,
                   "combines": [{"code": m.code, "status": m.status, "usable": world.usable(m)} for m in combines]},
        "incident": {"reference": incident.reference, "severity": incident.severity, "description": incident.description},
        "summary": proposal.summary, "apply_report": approved.apply_report, "items": rows, "invoices": invoices,
        "schedule_before": _schedule(before, bk), "schedule_after": _schedule(after, {**bk, **{c.id: c for c in Booking.objects.filter(id__in=after_ids)}}),
        "draft_messages": [{"booking": r["reference"], "text": r["draft_message"]} for r in rows],
    }
    sim.say(f"{target.code} broke down with {len(affected)} booking(s) on it ({sum(1 for a in affected if a['phase'] == 'active')} in progress, "
            f"{sum(1 for a in affected if a['phase'] == 'upcoming')} upcoming).")
    sim.say(f"The recovery engine found a replacement for {len(rec)} and could not for {len(unres)}"
            + (f" (total delay {sum(delays)} min, worst {max(delays, default=0)} min)." if rec else "."))
    for r in rows:
        if r["created_as"] == "in_progress" and r.get("done_quantity") is not None:
            sim.say(f"{r['reference']} was in progress: {r['done_quantity']} of {r['quantity']:g} acres counted as done ({r['done_source']}); the remaining {r['remaining_quantity']} continues as {r['continuation'] or 'no booking (unresolved)'}.")
    for r in unres[:3]:
        sim.say(f"{r['reference']} stays unresolved: {r['reasons'][-1] if r['reasons'] else 'no reason recorded'}")
    if not p["spare_available"]:
        sim.say("The spare combine was NOT assumed serviceable, so the live fleet status decides what can replace the broken machine.")


def _item(it):
    return {"booking": it.booking_id, "phase": it.phase, "outcome": it.outcome, "strategy": it.strategy, "delay_minutes": it.delay_minutes,
            "original": it.original, "replacement": it.replacement, "reasons": it.reasons, "draft_message": it.draft_message,
            "done_quantity": it.done_quantity, "remaining_quantity": it.remaining_quantity, "done_source": it.done_source}


def _schedule(assigns, bk):
    out = []
    for bid, a in sorted(assigns.items(), key=lambda kv: kv[1]["start"]):
        b = bk.get(bid)
        out.append({"booking": bid, "reference": b.reference if b else bid, "start": a["start"], "end": a["end"],
                    "machines": [m.code for m in a["equipment"]], "operator": a["operator"].name if a["operator"] else None})
    return out


register(Spec(
    key="machine_breakdown", order=2, icon="wrench", title="Machine breakdown",
    tagline="A combine harvester fails mid-season with jobs queued behind it.",
    summary=("A combine harvester breaks while one job is running and others are booked. The real breakdown service marks it unusable, the real "
             "recovery engine searches replacement machines and later slots, bills the finished part of the running job and books the rest."),
    engines=["scheduling.scheduler.preview_plan / apply_plan", "fleet.services.report_breakdown", "fleet.recovery.build_proposal / approve_proposal",
             "bookings.services.complete_booking + finance invoice (finished part)"],
    params=[SEED,
            P("bookings", "Upcoming harvest bookings", "int", 6, min=1, max=14),
            P("active_job", "Include a job already in progress", "bool", True),
            P("spare_available", "Assume the other combine is serviceable", "bool", True, help="Off = the live fleet status decides (a combine under maintenance cannot replace it)."),
            P("severity", "Severity", "choice", "major", choices=[{"value": "minor", "label": "Minor"}, {"value": "major", "label": "Major"}, {"value": "critical", "label": "Critical"}]),
            P("description", "What broke", "text", "Hydraulic pump failure, cutter bar stuck")],
    run=run))
