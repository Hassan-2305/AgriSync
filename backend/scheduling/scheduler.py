"""
KrishiFlow scheduling - public entry points (the v2 engine lives in scheduling/engine.py, read its docstring).

    allocate_booking(booking, fixed_start=None)   schedule ONE pending booking (writes, one transaction)
    allocate_pending_bookings(booking_ids=None)   batch run in fair/urgency queue order (writes)
    preview_plan(booking_ids=None, user=None)     batch PROPOSAL with explanations - writes NO reservations
    apply_plan(plan, booking_ids=None)            re-validate every proposed item against the current state, then write
    validate_move(...) / reschedule_booking(...)  dry-run / manager-approved move of an already scheduled booking

The older helpers below (load_busy_map, is_free, resource_rank, plan_for_slot, _save_plan) are the original v1
building blocks; they are kept because seed_demo and the guide still use them. New code should use the engine.
"""
from datetime import datetime, time, timedelta

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone

from bookings.models import Booking, Service
from config.exceptions import BusinessError
from equipment.models import Category, Equipment, Operator

from . import engine
from .engine import (LABELS, Context, Plan, candidate_starts, day_window, local_date, overlaps, queue_order,  # noqa: F401 (re-exported)
                     round_up_to_slot, stamp)
from .models import Reservation, SchedulePlan, SchedulingConfig


# ---------------------------------------------------------------- availability
def load_busy_map(range_start, range_end):
    """{('equipment', id) | ('operator', id): [(start, end), ...]} for every reservation touching the range."""
    busy = {}
    for r in Reservation.objects.filter(start__lt=range_end, end__gt=range_start):
        key = ("equipment", r.equipment_id) if r.equipment_id else ("operator", r.operator_id)
        busy.setdefault(key, []).append((r.start, r.end))
    return busy


def is_free(busy, key, start, end):
    return not any(overlaps(start, end, s, e) for s, e in busy.get(key, []))


def resource_rank(kind, resource, busy):
    """
    SOFT PREFERENCE: among free candidates pick the least-booked one (spreads wear and workload),
    then the lowest code/name for a stable, predictable result. Change this tuple to change priorities.
    """
    bookings_held = len(busy.get((kind, resource.id), []))
    return (bookings_held, getattr(resource, "code", resource.name))


# ---------------------------------------------------------------- planning one slot
def _compatible(chosen):
    """Every attachment in `chosen` must list every tractor in `chosen` as compatible (explicit, never assumed)."""
    tractors = [e for e in chosen if e.category == Category.TRACTOR]
    for attachment in (e for e in chosen if e.category != Category.TRACTOR):
        allowed = {t.id for t in attachment.compatible_tractors.all()}
        if any(t.id not in allowed for t in tractors):
            return False
    return True


def plan_for_slot(service, start, end, busy, machines_by_category, operators):
    """Return a Plan if every required resource is free in [start, end), else None."""
    categories = list(service.required_categories)

    def search(index, chosen):
        if index == len(categories):
            return chosen
        free = [m for m in machines_by_category[categories[index]] if is_free(busy, ("equipment", m.id), start, end)]
        for machine in sorted(free, key=lambda m: resource_rank("equipment", m, busy)):
            if _compatible(chosen + [machine]):
                found = search(index + 1, chosen + [machine])
                if found:
                    return found
        return None

    chosen = search(0, [])
    if chosen is None:
        return None

    operator = None
    if service.operator_skill:
        local_start, local_end = timezone.localtime(start).time(), timezone.localtime(end).time()
        qualified = [
            o for o in operators
            if service.operator_skill in o.skills            # hard: has the skill
            and o.shift_start <= local_start and local_end <= o.shift_end   # hard: job fits inside their shift
            and is_free(busy, ("operator", o.id), start, end)  # hard: not on another job
        ]
        if not qualified:
            return None
        operator = min(qualified, key=lambda o: resource_rank("operator", o, busy))
    return Plan(start=start, end=end, equipment=chosen, operator=operator)


def explain_failure(booking, machines_by_category, operators):
    """Plain-English reason shown to the manager when nothing fits."""
    service = booking.service
    for category in service.required_categories:
        usable = machines_by_category[category]
        if not usable:
            total = Equipment.objects.filter(category=category)
            broken = total.exclude(status=Equipment.Status.AVAILABLE).count()
            return (f"No {LABELS[category].lower()} is available for scheduling "
                    f"({total.count()} in fleet, {broken} under maintenance or out of service).")
    if service.operator_skill:
        skilled = [o for o in operators if service.operator_skill in o.skills]
        if not skilled:
            return f"No active operator is qualified for {LABELS[service.operator_skill].lower()} work."
    names = ", ".join(LABELS[c].lower() for c in service.required_categories)
    deadline = f" before {booking.needed_by:%d %b}" if booking.needed_by else ""
    first = max(booking.requested_date, timezone.localdate())
    return (f"No free slot{deadline} between {first:%d %b} and "
            f"{(first + timedelta(days=settings.SCHEDULE_HORIZON_DAYS)):%d %b}: every matching {names}"
            f"{' and qualified operator' if service.operator_skill else ''} is already booked or off shift.")


# ---------------------------------------------------------------- v2 entry points
_BOOKING_JOINS = ("service", "farmer__village", "field__village")


def _save_plan(booking, plan):
    """Write every reservation + update the booking. Called inside the caller's transaction."""
    rows = [Reservation(booking=booking, equipment=m, start=plan.start, end=plan.end) for m in plan.equipment]
    if plan.operator:
        rows.append(Reservation(booking=booking, operator=plan.operator, start=plan.start, end=plan.end))
    Reservation.objects.bulk_create(rows)
    booking.status = Booking.Status.SCHEDULED
    booking.scheduled_start, booking.scheduled_end = plan.start, plan.end
    booking.save(update_fields=["status", "scheduled_start", "scheduled_end"])


def _lock_resources(categories):
    """
    Concurrency protection #1: lock the candidate rows in a FIXED order (booking, machines by id, operators by id).
    A second allocation needing the same rows waits here, then re-reads the reservations and sees ours.
    Same order everywhere (allocate / apply / reschedule) => no deadlocks. Protection #2 is the PostgreSQL exclusion constraint.
    """
    list(Equipment.objects.select_for_update().filter(category__in=categories).order_by("id"))
    list(Operator.objects.select_for_update().order_by("id"))


def _lock_everything():
    list(Equipment.objects.select_for_update().order_by("id"))
    list(Operator.objects.select_for_update().order_by("id"))


class AllocationResult:
    def __init__(self, booking, scheduled, message, plan=None, explanation=None):
        self.booking, self.scheduled, self.message, self.plan = booking, scheduled, message, plan
        self.explanation = explanation or {}

    def as_dict(self):
        data = {
            "booking": self.booking.id, "reference": self.booking.reference, "farmer_name": self.booking.farmer.name,
            "scheduled": self.scheduled, "message": self.message, "explanation": self.explanation,
        }
        if self.plan:
            data.update(
                start=self.plan.start, end=self.plan.end,
                equipment=[f"{m.code} {m.name}" for m in self.plan.equipment],
                operator=self.plan.operator.name if self.plan.operator else None,
            )
        return data


def _queue_info_for(booking, cfg):
    pending = Booking.objects.filter(status=Booking.Status.PENDING)
    for b, info in queue_order(pending, cfg):
        if b.id == booking.id:
            return info
    return None


def allocate_booking(booking, fixed_start=None, queue_info=None):
    """
    Try to schedule one pending booking. Returns an AllocationResult (never raises for 'no room');
    on success the booking is Scheduled and all its reservations exist - or nothing was written at all.
    """
    try:
        with transaction.atomic():
            booking = Booking.objects.select_for_update(of=("self",)).select_related(*_BOOKING_JOINS).get(pk=booking.pk)
            if booking.status != Booking.Status.PENDING:
                raise BusinessError(f"Booking {booking.reference} is '{booking.status}', only pending bookings can be scheduled.", code="invalid_transition")
            _lock_resources(booking.service.required_categories)
            ctx = Context()  # read AFTER taking the locks
            queue_info = queue_info or _queue_info_for(booking, ctx.cfg)
            decision = ctx.decide(booking, fixed_start=fixed_start, queue=queue_info)
            if decision.ok:
                _save_plan(booking, decision.plan)
            return AllocationResult(booking, decision.ok, decision.message, decision.plan, decision.explanation)
    except IntegrityError:
        # The exclusion constraint caught a clash our own check missed (e.g. a write that skipped the locks).
        raise BusinessError("Another booking just took one of these resources. Please try again.", code="conflict")


def allocate_pending_bookings(booking_ids=None):
    """Batch run in queue order (first come first served; urgency first when enabled), each booking in its own transaction."""
    queue = Booking.objects.filter(status=Booking.Status.PENDING).select_related(*_BOOKING_JOINS)
    if booking_ids:
        queue = queue.filter(id__in=booking_ids)
    return [allocate_booking(b, queue_info=info) for b, info in queue_order(queue)]


def preview_plan(booking_ids=None, user=None):
    """
    PREVIEW: run the engine over the pending queue in memory (each decision sees the earlier ones) and store the
    proposal as a SchedulePlan. NO reservations are written and no booking changes.
    """
    queue = Booking.objects.filter(status=Booking.Status.PENDING).select_related(*_BOOKING_JOINS)
    if booking_ids:
        queue = queue.filter(id__in=booking_ids)
    ctx = Context()
    items = []
    for booking, info in queue_order(queue, ctx.cfg, ctx.now):
        decision = ctx.decide(booking, queue=info)
        ctx.commit(decision)
        items.append(decision.as_item())
    ok = [i for i in items if i["scheduled"]]
    summary = dict(
        total=len(items), schedulable=len(ok), unschedulable=len(items) - len(ok),
        travel_minutes_estimate=sum(i["explanation"].get("travel", {}).get("minutes", 0) for i in ok),
        reordered=sum(1 for i in items if i["explanation"].get("queue") and i["explanation"]["queue"]["position"] != i["explanation"]["queue"]["fair_position"]),
    )
    cfg = ctx.cfg
    snapshot = {f: getattr(cfg, f) for f in ("travel_buffer_enabled", "urgency_enabled", "aging_hours", "weight_load", "weight_travel", "weight_idle", "weight_group")}
    return SchedulePlan.objects.create(created_by=user if getattr(user, "is_authenticated", False) else None,
                                       items=items, summary=summary, config_snapshot=snapshot)


def apply_plan(plan, booking_ids=None):
    """
    Approve a previewed plan. ONE transaction: lock (bookings, machines, operators in id order), re-validate every
    item against the CURRENT state with the same hard-constraint checks, write the ones that still fit and report the
    rest. Nothing is silently re-planned and no confirmed booking is touched.
    """
    from django.utils.dateparse import parse_datetime

    with transaction.atomic():
        plan = SchedulePlan.objects.select_for_update().get(pk=plan.pk)
        if plan.status != SchedulePlan.Status.PROPOSED:
            raise BusinessError(f"Plan #{plan.pk} was already {plan.status}. Create a new preview.", code="plan_not_open")
        items = [i for i in plan.items if i.get("scheduled") and (not booking_ids or i["booking"] in booking_ids)]
        bookings = {b.id: b for b in Booking.objects.select_for_update(of=("self",)).select_related(*_BOOKING_JOINS)
                    .filter(id__in=sorted(i["booking"] for i in items)).order_by("id")}
        _lock_everything()
        ctx = Context()
        by_id = {m.id: m for m in ctx.equipment}
        ops = {o.id: o for o in ctx.operators}
        applied, failed = [], []
        for item in items:
            booking = bookings.get(item["booking"])
            row = dict(booking=item["booking"], reference=item["reference"], farmer_name=item["farmer_name"], service_name=item["service_name"])
            if booking is None or booking.status != Booking.Status.PENDING:
                failed.append({**row, "reason": f"Booking is now '{booking.status if booking else 'missing'}', so it was left untouched.", "issues": []})
                continue
            machines = [by_id[e["id"]] for e in item["equipment"] if e["id"] in by_id]
            operator = ops.get(item["operator"]["id"]) if item.get("operator") else None
            start, end = parse_datetime(item["start"]), parse_datetime(item["end"])
            issues = ctx.check_assignment(booking, start, end, machines, operator) if len(machines) == len(item["equipment"]) else \
                [engine.Issue("missing", "A machine in the plan no longer exists")]
            if issues:
                failed.append({**row, "reason": issues[0].text, "issues": [i._asdict() for i in issues]})
                continue
            try:
                with transaction.atomic():
                    p = Plan(start, end, machines, operator)
                    _save_plan(booking, p)
            except IntegrityError:
                failed.append({**row, "reason": "Another reservation took one of these resources first.", "issues": []})
                continue
            ctx.commit(engine.Decision(booking, True, "", p))
            applied.append({**row, "start": item["start"], "end": item["end"]})
        plan.status = SchedulePlan.Status.APPLIED
        plan.applied_at = timezone.now()
        plan.result = dict(applied=applied, failed=failed)
        plan.save(update_fields=["status", "applied_at", "result"])
    return plan


# ---------------------------------------------------------------- moving an already scheduled booking
def _build_move(booking, ctx, start, equipment_ids, operator_id):
    """Resolve the proposed (start, end, machines, operator) for a move; the booking's own reservations are ignored by ctx."""
    current = list(Reservation.objects.filter(booking=booking))
    by_id = {m.id: m for m in ctx.equipment}
    ops = {o.id: o for o in ctx.operators}
    old_machines = [by_id[r.equipment_id] for r in current if r.equipment_id]
    old_operator = next((ops[r.operator_id] for r in current if r.operator_id), None)
    if equipment_ids is not None:
        missing = [i for i in equipment_ids if i not in by_id]
        if missing:
            raise BusinessError("Unknown equipment in the request.", code="validation_error", status_code=400)
        machines = [by_id[i] for i in equipment_ids]
    else:
        machines = old_machines
    if operator_id is None and old_operator and booking.service.operator_skill:
        operator = old_operator
    else:
        operator = ops.get(operator_id) if operator_id else None
    duration = booking.scheduled_end - booking.scheduled_start
    new_start = start or booking.scheduled_start
    return new_start, new_start + duration, machines, operator


def validate_move(booking, start=None, equipment_ids=None, operator_id=None):
    """DRY RUN of a reschedule. Never writes. Returns {valid, issues[], proposed{}}."""
    booking = Booking.objects.select_related(*_BOOKING_JOINS).get(pk=booking.pk)
    if booking.status != Booking.Status.SCHEDULED:
        raise BusinessError(f"Only scheduled bookings can be moved; {booking.reference} is '{booking.status}'.", code="invalid_transition")
    ctx = Context(exclude_booking_ids=[booking.id])
    s, e, machines, operator = _build_move(booking, ctx, start, equipment_ids, operator_id)
    issues = ctx.check_assignment(booking, s, e, machines, operator)
    loc, place = engine.booking_location(booking)
    day_job = booking.service.billing_unit != Service.Unit.DAY
    travel = [ctx.approach(("equipment", m.id), m.code, s, e, loc, place, day_job)["minutes"] for m in machines]
    if operator:
        travel.append(ctx.approach(("operator", operator.id), operator.name, s, e, loc, place, day_job)["minutes"])
    return dict(
        valid=not issues, issues=[i._asdict() for i in issues],
        proposed=dict(start=s, end=e, equipment=[dict(id=m.id, code=m.code) for m in machines],
                      operator=dict(id=operator.id, name=operator.name) if operator else None,
                      travel_minutes=max(travel or [0]), travel_is_estimate=True),
    )


def reschedule_booking(booking, start=None, equipment_ids=None, operator_id=None):
    """
    Manager-approved move of a SCHEDULED booking, validated by the same engine, atomic: the old reservations are
    freed and the new ones created in one transaction (or nothing changes). In-progress/completed work is never moved.
    """
    try:
        with transaction.atomic():
            booking = Booking.objects.select_for_update(of=("self",)).select_related(*_BOOKING_JOINS).get(pk=booking.pk)
            if booking.status != Booking.Status.SCHEDULED:
                raise BusinessError(f"Only scheduled bookings can be rescheduled; {booking.reference} is '{booking.status}'.", code="invalid_transition")
            _lock_everything()
            ctx = Context(exclude_booking_ids=[booking.id])
            s, e, machines, operator = _build_move(booking, ctx, start, equipment_ids, operator_id)
            issues = ctx.check_assignment(booking, s, e, machines, operator)
            if issues:
                raise BusinessError(issues[0].text, code="reschedule_invalid", details={"issues": [i._asdict() for i in issues]})
            Reservation.objects.filter(booking=booking).delete()
            booking.status = Booking.Status.PENDING  # _save_plan sets it back to scheduled with the new window
            _save_plan(booking, Plan(s, e, machines, operator))
            return booking
    except IntegrityError:
        raise BusinessError("Another booking just took one of these resources. Please try again.", code="conflict")
