"""
Breakdown RECOVERY ENGINE.

build_proposal(incident)  - searches for a way to rescue every booking that held the broken machine and STORES the
                            result as a RecoveryProposal. It never writes reservations or bookings.
approve_proposal(proposal) - manager approval: re-validates every item against the live database inside one
                            transaction (rows locked, exclusion constraints still the final guard) and applies it.

Search per affected booking (cheapest change first):
  1. same time slot, swap only the broken machine for a free, allocatable, compatible one (operator and the other
     machines stay);
  2. same slot, full re-plan (scheduler.plan_for_slot);
  3. later slots, same day then following days, up to the farmer's needed-by date / the scheduling horizon.
Reuses scheduling.scheduler: overlaps, day_window, round_up_to_slot, is_free, plan_for_slot, resource_rank.
Travel time is not modelled (limitation, see docs/v2/fleet.md).
"""
from collections import defaultdict
from datetime import datetime, timedelta
from decimal import Decimal

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone

from bookings.models import Booking, Service
from bookings.services import compute_pricing, complete_booking
from config.exceptions import BusinessError
from equipment.models import Category, Equipment, Operator
from scheduling import scheduler as sch
from scheduling.models import Reservation

from .models import RecoveryItem, RecoveryProposal
from .services import affected_bookings, is_allocatable

D = Decimal
LABELS = dict(Category.choices)
DONE_ATTRS = ("verified_quantity", "recorded_quantity", "quantity_done", "completed_quantity", "actual_quantity")


# ------------------------------------------------------------------ small helpers
def _fmt(dt):
    return timezone.localtime(dt).strftime("%a %d %b, %H:%M")


def _hm(dt):
    return timezone.localtime(dt).strftime("%H:%M")


def _duration_text(minutes):
    if minutes <= 0:
        return "no delay"
    h, m = divmod(int(minutes), 60)
    return " ".join(p for p in (f"{h} h" if h else "", f"{m} min" if m else "") if p)


def _iso(dt):
    return dt.isoformat()


def _parse(value):
    return datetime.fromisoformat(value)


def _assignment(start, end, equipment, operator):
    return {
        "start": _iso(start), "end": _iso(end),
        "equipment": [{"id": m.id, "code": m.code, "name": m.name, "category": m.category} for m in equipment],
        "operator": {"id": operator.id, "name": operator.name} if operator else None,
    }


def _compatible(chosen, compat=None):
    """Every attachment must list every tractor in the set as compatible (explicit, never assumed)."""
    tractors = [e for e in chosen if e.category == Category.TRACTOR]
    for attachment in (e for e in chosen if e.category != Category.TRACTOR):
        allowed = compat[attachment.id] if compat and attachment.id in compat else {t.id for t in attachment.compatible_tractors.all()}
        if any(t.id not in allowed for t in tractors):
            return False
    return True


def _operator_ok(service, operator, start, end):
    if not service.operator_skill:
        return True
    if not operator.is_active or service.operator_skill not in operator.skills:
        return False
    ls, le = timezone.localtime(start).time(), timezone.localtime(end).time()
    return operator.shift_start <= ls and le <= operator.shift_end


def recorded_quantity(booking, overrides, now):
    """(quantity done so far, where the figure came from). Verified field records win over estimates."""
    if str(booking.id) in overrides:
        return min(D(overrides[str(booking.id)]), booking.quantity), "entered by the manager"
    execution = getattr(booking, "execution", None)
    if execution is not None:
        for attr in DONE_ATTRS:
            value = getattr(execution, attr, None)
            if value:
                return min(D(value), booking.quantity), "recorded in the field execution log"
    if booking.actual_quantity:
        return min(booking.actual_quantity, booking.quantity), "recorded on the booking"
    started = booking.started_at
    if started:
        hours = D(str((now - started).total_seconds() / 3600))
        unit = booking.service.billing_unit
        if unit == Service.Unit.HOUR:
            qty = hours
        elif unit == Service.Unit.ACRE and booking.service.acres_per_hour:
            qty = hours * booking.service.acres_per_hour
        else:
            qty = D(0)
        qty = min(qty.quantize(D("0.01")), booking.quantity)
        return qty, "ESTIMATED from elapsed run time (no field record found) - confirm before approving"
    return D(0), "no work recorded"


# ------------------------------------------------------------------ busy map (keeps booking ids so own rows can be excluded)
def _load_busy(range_start, range_end):
    rows = defaultdict(list)
    for r in Reservation.objects.filter(start__lt=range_end, end__gt=range_start):
        key = ("equipment", r.equipment_id) if r.equipment_id else ("operator", r.operator_id)
        rows[key].append((r.start, r.end, r.booking_id))
    return rows


def _plain(rows, exclude=()):
    return {k: [(s, e) for s, e, b in v if b not in exclude] for k, v in rows.items()}


def _blocker(rows, key, start, end, exclude=()):
    for s, e, b in rows.get(key, []):
        if b not in exclude and sch.overlaps(start, end, s, e):
            return s, e, b
    return None


# ------------------------------------------------------------------ search for one booking
class _Context:
    def __init__(self, now, busy_rows, pool, all_machines, operators, refs):
        self.now, self.busy_rows, self.pool = now, busy_rows, pool
        self.compat = {m.id: {t.id for t in m.compatible_tractors.all()} for ms in all_machines.values() for m in ms}
        self.all_machines, self.operators, self.refs = all_machines, operators, refs

    def ref(self, booking_id):
        if booking_id not in self.refs:
            self.refs[booking_id] = Booking.objects.filter(pk=booking_id).values_list("reference", flat=True).first() or f"#{booking_id}"
        return self.refs[booking_id]


def _slots(booking, first_dt, now, duration, horizon_cap=True):
    """Start times to try: the exact first_dt, then the slot grid forward day by day."""
    first = max(first_dt, now)
    first_day = timezone.localtime(first).date()
    last_day = first_day + timedelta(days=settings.SCHEDULE_HORIZON_DAYS)
    step = timedelta(minutes=settings.SCHEDULE_SLOT_MINUTES)
    seen = set()
    day = first_day
    while day <= last_day:
        ws, we = sch.day_window(day)
        earliest = max(ws, sch.round_up_to_slot(first)) if day == first_day else ws
        # The exact first_dt is only a candidate when it is a valid start: inside the working window and (for hourly
        # work) finishing before closing. A breakdown reported at 22:07 or 03:00 therefore rolls to the next working slot.
        if day == first_day and first_dt >= now and first_dt not in seen and ws <= first_dt < we and (
                booking.service.billing_unit == Service.Unit.DAY or first_dt + duration <= we):
            seen.add(first_dt)
            yield first_dt
        if booking.service.billing_unit == Service.Unit.DAY:
            if earliest < we and earliest not in seen:
                seen.add(earliest)
                yield earliest
        else:
            start = earliest
            while start + duration <= we:
                if start not in seen:
                    seen.add(start)
                    yield start
                start += step
        day += timedelta(days=1)


def _substitute(ctx, booking, broken, keep_eq, keep_op, start, end, plain):
    """Swap only the broken machine; everything else on the job stays. Returns (machines, operator) or None."""
    service = booking.service
    if keep_op is not None and not (_operator_ok(service, keep_op, start, end) and sch.is_free(plain, ("operator", keep_op.id), start, end)):
        return None
    if any(not sch.is_free(plain, ("equipment", m.id), start, end) for m in keep_eq):
        return None
    candidates = [m for m in ctx.pool.get(broken.category, []) if m.id != broken.id and sch.is_free(plain, ("equipment", m.id), start, end)]
    for m in sorted(candidates, key=lambda m: sch.resource_rank("equipment", m, plain)):
        if _compatible(keep_eq + [m], ctx.compat):
            return keep_eq + [m], keep_op
    return None


def _explain_candidates(ctx, booking, broken, keep_eq, start, end):
    """Plain-English reason each machine of the broken category was (not) usable at the ORIGINAL time."""
    lines = []
    peers = [m for m in ctx.all_machines.get(broken.category, []) if m.id != broken.id]
    for m in sorted(peers, key=lambda m: m.code):
        ok, reason = is_allocatable(m)
        if not ok:
            lines.append(f"{m.code}: {reason}")
            continue
        hit = _blocker(ctx.busy_rows, ("equipment", m.id), start, end, exclude={booking.id})
        if hit:
            lines.append(f"{m.code}: already booked {_hm(hit[0])}-{_hm(hit[1])} ({ctx.ref(hit[2])}).")
            continue
        if not _compatible(keep_eq + [m], ctx.compat):
            lines.append(f"{m.code}: free, but not listed as compatible with {', '.join(e.code for e in keep_eq) or 'the other machine on this job'}.")
            continue
        lines.append(f"{m.code}: free and compatible.")
    if not peers:
        lines.append(f"No other {LABELS.get(broken.category, broken.category).lower()} exists in the fleet.")
    return lines[:10]


def _plan_item(ctx, proposal, aff, overrides):
    booking, broken_row, phase = aff["booking"], aff["reservation"], aff["phase"]
    service, now = booking.service, ctx.now
    broken = broken_row.equipment
    rows = list(Reservation.objects.filter(booking=booking).select_related("equipment", "operator"))
    keep_eq = [r.equipment for r in rows if r.equipment_id and r.equipment_id != broken.id]
    keep_op = next((r.operator for r in rows if r.operator_id), None)
    orig_start = min(r.start for r in rows)
    orig_end = max(r.end for r in rows)
    original = _assignment(orig_start, orig_end, [r.equipment for r in rows if r.equipment_id], keep_op)

    item = RecoveryItem(proposal=proposal, booking=booking, phase=phase, original=original, outcome=RecoveryItem.Outcome.UNRESOLVED)
    reasons = [f"{broken.code} {broken.name} is out of action ({broken.get_status_display().lower()})."]
    qty_for_plan = booking.quantity
    window_start = orig_start
    if phase == "active":
        done, source = recorded_quantity(booking, overrides, now)
        remaining = booking.quantity - done
        item.done_quantity, item.remaining_quantity, item.done_source = done, remaining, source
        reasons.append(f"Job was in progress: {done} of {booking.quantity} {service.billing_unit}(s) done ({source}). "
                       "Completed work is kept and billed; only the remainder is re-planned.")
        if remaining <= 0:
            item.outcome, item.strategy, item.delay_minutes = RecoveryItem.Outcome.RECOVERABLE, "none", 0
            reasons.append("Nothing remains to be done, so no replacement is needed.")
            item.reasons = reasons
            return item
        qty_for_plan = remaining
        window_start = sch.round_up_to_slot(now)

    try:
        duration_h, _ = compute_pricing(service, qty_for_plan, booking.agreed_rate)
    except BusinessError as exc:
        item.reasons = reasons + [exc.message]
        return item
    duration = timedelta(hours=float(duration_h))
    plain = _plain(ctx.busy_rows, exclude={booking.id})
    ref_time = orig_start if phase == "upcoming" else now
    explain_end = (orig_start + duration) if phase == "upcoming" else (sch.round_up_to_slot(now) + duration)
    explain_start = orig_start if phase == "upcoming" else sch.round_up_to_slot(now)
    reasons += [f"At the original time ({_hm(explain_start)}-{_hm(explain_end)}):"] + [
        "  " + l for l in _explain_candidates(ctx, booking, broken, keep_eq, explain_start, explain_end)]

    found, tried, earliest_any = None, 0, None
    for start in _slots(booking, window_start, now, duration):
        tried += 1
        end = start + duration
        sub = _substitute(ctx, booking, broken, keep_eq, keep_op, start, end, plain)
        machines, operator = sub if sub else (None, None)
        if not sub:
            plan = sch.plan_for_slot(service, start, end, plain, ctx.pool, ctx.operators)
            if plan:
                machines, operator = plan.equipment, plan.operator
        if machines is None:
            continue
        if booking.needed_by and timezone.localtime(start).date() > booking.needed_by:
            earliest_any = (start, end, machines, operator)
            break  # first workable slot is already after the hard deadline
        found = (start, end, machines, operator, bool(sub))
        break

    if found:
        start, end, machines, operator, swap_only = found
        delay = int((start - ref_time).total_seconds() // 60)
        delay = max(delay, 0)
        same_set = {m.id for m in machines} - {broken.id} >= {m.id for m in keep_eq}
        item.strategy = ("continuation" if phase == "active" and (item.done_quantity or 0) > 0
                         else "substitute" if swap_only and delay == 0 else "reschedule" if delay else "replan")
        item.outcome = RecoveryItem.Outcome.RECOVERABLE
        item.replacement = _assignment(start, end, machines, operator)
        item.delay_minutes = delay
        new_codes = ", ".join(m.code for m in machines)
        reasons.append(f"Recommended: {new_codes}" + (f" with {operator.name}" if operator else "") + f", {_fmt(start)}-{_hm(end)}"
                       + (" - same time, only the broken machine swapped." if delay == 0 and swap_only else f" - {_duration_text(delay)} later than planned."))
        if not same_set and delay == 0:
            reasons.append("Other machines had to change as well because the original combination was not available together.")
        if tried > 1:
            reasons.append(f"Checked {tried} start times; this is the earliest that works.")
    else:
        if earliest_any:
            start = earliest_any[0]
            reasons.append(f"The earliest workable slot ({_fmt(start)}) is after the farmer's needed-by date "
                           f"({booking.needed_by:%d %b}), which is a hard limit, so it was not proposed.")
        else:
            last = timezone.localtime(window_start).date() + timedelta(days=settings.SCHEDULE_HORIZON_DAYS)
            reasons.append(f"Checked {tried} start times up to {last:%d %b}: no slot has every required machine "
                           f"(compatible with each other){' and a qualified operator on shift' if service.operator_skill else ''} free.")
        item.strategy = "none"
    item.reasons = reasons
    return item


def _draft(item, booking):
    farmer = booking.farmer
    head = f"Namaste {farmer.name}, "
    job = f"your {booking.service.name} job {booking.reference}"
    if item.outcome == RecoveryItem.Outcome.UNRESOLVED:
        body = (f"{job} (planned {_fmt(_parse(item.original['start']))}) is affected by a machine breakdown. We are still "
                "arranging a replacement and will confirm a new time as soon as we can. We apologise for the trouble.")
    elif item.strategy == "none":
        body = f"{job} was already finished before the machine broke down; no further work is needed."
    elif item.strategy == "continuation":
        r = item.replacement
        body = (f"the machine on {job} broke down during work. {item.done_quantity} of {booking.quantity} {booking.service.billing_unit}(s) "
                f"is done and will be billed as completed. The remaining {item.remaining_quantity} is booked for "
                f"{_fmt(_parse(r['start']))}. We apologise for the interruption.")
    elif item.delay_minutes == 0:
        body = f"{job} stays on time ({_fmt(_parse(item.replacement['start']))}): we have replaced the machine that broke down."
    else:
        body = (f"a machine breakdown has moved {job} to {_fmt(_parse(item.replacement['start']))}, "
                f"{_duration_text(item.delay_minutes)} later than planned. We apologise for the delay.")
    return f"[DRAFT - not sent] {head}{body}"


# ------------------------------------------------------------------ build
def build_proposal(incident, created_by=None, done_overrides=None):
    """Create and store a RecoveryProposal for `incident`. Read-only with respect to bookings/reservations."""
    overrides = {str(k): str(v) for k, v in (done_overrides or {}).items()}
    now = timezone.now()
    equipment = incident.equipment
    affected = affected_bookings(equipment, now)
    affected.sort(key=lambda a: (a["phase"] != "active", -a["booking"].urgency, a["reservation"].start))

    with transaction.atomic():
        RecoveryProposal.objects.filter(incident=incident, status=RecoveryProposal.Status.PROPOSED).update(
            status=RecoveryProposal.Status.SUPERSEDED)
        proposal = RecoveryProposal.objects.create(incident=incident, created_by=created_by if getattr(created_by, "pk", None) else None,
                                                   overrides=overrides)
        cats = {c for a in affected for c in a["booking"].service.required_categories} | {equipment.category}
        machines = list(Equipment.objects.filter(category__in=cats).prefetch_related("compatible_tractors").order_by("code"))
        all_machines, pool = defaultdict(list), defaultdict(list)
        for m in machines:
            all_machines[m.category].append(m)
            if is_allocatable(m)[0]:
                pool[m.category].append(m)
        operators = list(Operator.objects.filter(is_active=True))
        horizon_end = timezone.make_aware(datetime.combine(
            timezone.localdate() + timedelta(days=settings.SCHEDULE_HORIZON_DAYS + 3), datetime.max.time().replace(microsecond=0)))
        busy = _load_busy(now - timedelta(days=1), horizon_end + timedelta(days=1))
        ctx = _Context(now, busy, pool, all_machines, operators, {})

        items = []
        for aff in affected:
            item = _plan_item(ctx, proposal, aff, overrides)
            item.draft_message = _draft(item, aff["booking"])
            item.save()
            items.append(item)
            if item.outcome == RecoveryItem.Outcome.RECOVERABLE and item.replacement:
                # later items must see this plan's machines as taken
                bid = aff["booking"].id
                for key in list(busy):
                    busy[key] = [r for r in busy[key] if r[2] != bid]
                rep = item.replacement
                s, e = _parse(rep["start"]), _parse(rep["end"])
                for m in rep["equipment"]:
                    busy[("equipment", m["id"])].append((s, e, bid))
                if rep["operator"]:
                    busy[("operator", rep["operator"]["id"])].append((s, e, bid))
        rec = [i for i in items if i.outcome == "recoverable"]
        delays = [i.delay_minutes or 0 for i in rec]
        proposal.summary = {
            "affected": len(items), "recoverable": len(rec), "unresolved": len(items) - len(rec),
            "active": sum(1 for i in items if i.phase == "active"), "upcoming": sum(1 for i in items if i.phase == "upcoming"),
            "total_delay_minutes": sum(delays), "max_delay_minutes": max(delays, default=0),
            "built_at": _iso(now),
        }
        proposal.save(update_fields=["summary"])
    return proposal


# ------------------------------------------------------------------ approve
def _validate(item, booking, plan, ctx_rows, now, own_ids):
    """Live re-check of one stored replacement. Returns a list of plain-English problems (empty = still valid)."""
    problems = []
    start, end = _parse(plan["start"]), _parse(plan["end"])
    service = booking.service
    if start < now - timedelta(minutes=settings.SCHEDULE_SLOT_MINUTES):
        problems.append(f"the planned start ({_fmt(start)}) has already passed - generate a fresh proposal")
    ws, we = sch.day_window(timezone.localtime(start).date())
    if start < ws or (service.billing_unit != Service.Unit.DAY and end > we):
        problems.append("the plan falls outside working hours")
    machines = list(Equipment.objects.filter(id__in=[m["id"] for m in plan["equipment"]]).prefetch_related("compatible_tractors"))
    if len(machines) != len(plan["equipment"]):
        problems.append("a planned machine no longer exists")
    plain = _plain(ctx_rows, exclude=own_ids)
    for m in machines:
        ok, reason = is_allocatable(m)
        if not ok:
            problems.append(reason)
        elif not sch.is_free(plain, ("equipment", m.id), start, end):
            hit = _blocker(ctx_rows, ("equipment", m.id), start, end, exclude=own_ids)
            problems.append(f"{m.code} was booked by someone else meanwhile" + (f" ({_hm(hit[0])}-{_hm(hit[1])})" if hit else ""))
    if sorted(m.category for m in machines) != sorted(service.required_categories):
        problems.append("the machine set no longer matches what this service requires")
    elif not _compatible(machines):
        problems.append("the planned machines are not compatible with each other")
    if service.operator_skill:
        op = Operator.objects.filter(pk=(plan["operator"] or {}).get("id")).first()
        if op is None:
            problems.append("no operator is assigned in the plan")
        elif not _operator_ok(service, op, start, end):
            problems.append(f"{op.name} is no longer available for this shift/skill")
        elif not sch.is_free(plain, ("operator", op.id), start, end):
            problems.append(f"{op.name} was booked on another job meanwhile")
    return problems


def _write_reservations(booking, plan):
    start, end = _parse(plan["start"]), _parse(plan["end"])
    rows = [Reservation(booking=booking, equipment_id=m["id"], start=start, end=end) for m in plan["equipment"]]
    if plan["operator"]:
        rows.append(Reservation(booking=booking, operator_id=plan["operator"]["id"], start=start, end=end))
    Reservation.objects.bulk_create(rows)
    return start, end


def _apply_item(item, now, by):
    booking = Booking.objects.select_for_update().select_related("service", "farmer").get(pk=item.booking_id)
    plan = item.replacement
    if item.strategy == "none":
        return "Nothing to apply: the work was already complete."
    expected = Booking.Status.IN_PROGRESS if item.phase == "active" else Booking.Status.SCHEDULED
    if booking.status != expected:
        raise BusinessError(f"booking is now '{booking.status}', not '{expected}'", code="stale")
    if item.phase == "upcoming" or not (item.done_quantity or 0) > 0:
        Reservation.objects.filter(booking=booking).delete()
        start, end = _write_reservations(booking, plan)
        update = ["scheduled_start", "scheduled_end"]
        booking.scheduled_start, booking.scheduled_end = start, end
        if booking.status == Booking.Status.IN_PROGRESS:  # nothing was done: put it back to scheduled
            booking.status, booking.started_at, booking.meter_start = Booking.Status.SCHEDULED, None, None
            update += ["status", "started_at", "meter_start"]
        booking.save(update_fields=update)
        return f"Moved to {_fmt(start)}."
    # In-progress with work done: keep it, bill it, continue the remainder as a linked booking.
    worked_from = min(booking.started_at or now, now - timedelta(minutes=1))
    for r in Reservation.objects.filter(booking=booking, end__gt=now):
        # Keep the row as history of the time actually worked: [start, now). If the job began before its booked
        # start, pull the start back to when work really began so the row stays valid and frees the future.
        r.start = min(r.start, worked_from)
        r.end = now
        r.save(update_fields=["start", "end"])
    ref = booking.reference
    complete_booking(booking, actual_quantity=item.done_quantity,
                     actual_end=max(now, (booking.started_at or now) + timedelta(minutes=1)),  # a same-minute breakdown still has end > start
                    
                     completion_notes=f"Work stopped by machine breakdown; {item.done_quantity} done ({item.done_source}). "
                                      f"Remaining {item.remaining_quantity} continues as a linked booking.")
    duration, amount = compute_pricing(booking.service, item.remaining_quantity, booking.agreed_rate)
    start, end = _parse(plan["start"]), _parse(plan["end"])
    cont = Booking.objects.create(
        farmer=booking.farmer, service=booking.service, field=booking.field, urgency=max(booking.urgency, 1),
        urgency_reason="Continuation after breakdown", requested_date=timezone.localtime(start).date(),
        needed_by=booking.needed_by, quantity=item.remaining_quantity, estimated_duration_hours=duration,
        agreed_rate=booking.agreed_rate, estimated_amount=amount, status=Booking.Status.SCHEDULED,
        scheduled_start=start, scheduled_end=end,
        notes=f"Continuation of {ref} after a machine breakdown ({item.remaining_quantity} of {booking.quantity} remaining).")
    cont.reference = f"BK-{cont.pk:05d}"
    cont.save(update_fields=["reference"])
    _write_reservations(cont, plan)
    item.continuation_booking = cont
    return f"{ref} completed at {item.done_quantity}; remaining {item.remaining_quantity} booked as {cont.reference} on {_fmt(start)}."


def approve_proposal(proposal, by=None):
    """Re-validate and apply a stored proposal in ONE transaction. Items that fail revalidation are reported, not forced."""
    now = timezone.now()
    with transaction.atomic():
        proposal = RecoveryProposal.objects.select_for_update().select_related("incident__equipment").get(pk=proposal.pk)
        if proposal.status != RecoveryProposal.Status.PROPOSED:
            raise BusinessError(f"This proposal is already {proposal.get_status_display().lower()}. Generate a fresh one.", code="invalid_transition")
        items = list(proposal.items.select_related("booking__service", "booking__farmer").order_by("id"))
        eq_ids, op_ids = set(), set()
        for it in items:
            if it.outcome == "recoverable" and it.replacement:
                eq_ids |= {m["id"] for m in it.replacement["equipment"]}
                if it.replacement["operator"]:
                    op_ids.add(it.replacement["operator"]["id"])
        # same lock order as the scheduler: machines by id, then operators by id
        list(Equipment.objects.select_for_update().filter(id__in=eq_ids).order_by("id"))
        list(Operator.objects.select_for_update().filter(id__in=op_ids).order_by("id"))

        applied = failed = 0
        for it in items:
            if it.outcome != RecoveryItem.Outcome.RECOVERABLE or not it.replacement and it.strategy != "none":
                it.apply_status, it.apply_message = RecoveryItem.Apply.SKIPPED, "No recovery was found for this booking; it was left unchanged."
                it.save(update_fields=["apply_status", "apply_message"])
                continue
            rows = _load_busy(now - timedelta(days=1), now + timedelta(days=settings.SCHEDULE_HORIZON_DAYS + 5))
            problems = [] if it.strategy == "none" else _validate(it, it.booking, it.replacement, rows, now, {it.booking_id})
            if problems:
                it.apply_status, it.apply_message = RecoveryItem.Apply.FAILED, "Failed revalidation: " + "; ".join(problems) + "."
                failed += 1
            else:
                try:
                    with transaction.atomic():
                        msg = _apply_item(it, now, by)
                    it.apply_status, it.apply_message = RecoveryItem.Apply.APPLIED, msg
                    applied += 1
                except (IntegrityError, BusinessError) as exc:
                    text = exc.message if isinstance(exc, BusinessError) else "a resource was taken at the same moment"
                    it.apply_status, it.apply_message = RecoveryItem.Apply.FAILED, f"Failed while applying: {text}."
                    failed += 1
            it.save(update_fields=["apply_status", "apply_message", "continuation_booking"])
        proposal.status = RecoveryProposal.Status.PARTIAL if failed else RecoveryProposal.Status.APPROVED
        proposal.approved_by = by if getattr(by, "pk", None) else None
        proposal.approved_at = now
        proposal.apply_report = {"applied": applied, "failed": failed,
                                 "skipped": sum(1 for i in items if i.apply_status == "skipped")}
        proposal.save(update_fields=["status", "approved_by", "approved_at", "apply_report"])
    return proposal


def reject_proposal(proposal):
    if proposal.status != RecoveryProposal.Status.PROPOSED:
        raise BusinessError("Only an open proposal can be rejected.", code="invalid_transition")
    proposal.status = RecoveryProposal.Status.REJECTED
    proposal.save(update_fields=["status"])
    return proposal


def waiting_farmers(proposal):
    """Draft notifications grouped per farmer (NOT sent - there is no SMS/WhatsApp integration)."""
    grouped = {}
    for it in proposal.items.select_related("booking__farmer"):
        f = it.booking.farmer
        g = grouped.setdefault(f.id, {"farmer_id": f.id, "farmer": f.name, "phone": f.phone, "messages": []})
        g["messages"].append({"booking": it.booking.reference, "outcome": it.outcome, "text": it.draft_message})
    return list(grouped.values())
