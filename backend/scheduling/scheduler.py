"""
KrishiFlow scheduling engine - an explainable, constraint-aware GREEDY allocator (not a global optimiser).

For each pending booking (oldest first) it walks forward through time-slots and takes the FIRST slot in which
every required resource is free:
    machines of each required category (+ tractor/attachment compatibility)  and  a qualified operator on shift.
It then writes all the reservations in ONE transaction. Read docs/SCHEDULER_GUIDE.md for the walkthrough.

Where to change the rules (all in this file):
    * resource_rank()          - which free machine / operator is preferred (soft preference)
    * candidate_starts()       - which start times are tried and in what order
    * allocate_pending_bookings() - the queue order (currently first-come-first-served by created_at)
"""
from dataclasses import dataclass, field
from datetime import datetime, time, timedelta

from django.conf import settings
from django.db import IntegrityError, transaction
from django.utils import timezone

from bookings.models import Booking, Service
from config.exceptions import BusinessError
from equipment.models import Category, Equipment, Operator

from .models import Reservation

LABELS = dict(Category.choices)


# ---------------------------------------------------------------- time helpers
def overlaps(a_start, a_end, b_start, b_end):
    """Half-open intervals [start, end): a job ending at 10:00 does not clash with one starting at 10:00."""
    return a_start < b_end and b_start < a_end


def day_window(day):
    """Operating window for a calendar day, as timezone-aware datetimes."""
    start = timezone.make_aware(datetime.combine(day, time(settings.SCHEDULE_DAY_START_HOUR)))
    end = timezone.make_aware(datetime.combine(day, time(settings.SCHEDULE_DAY_END_HOUR)))
    return start, end


def round_up_to_slot(moment):
    slot = settings.SCHEDULE_SLOT_MINUTES * 60
    seconds = int(moment.timestamp())
    rounded = ((seconds + slot - 1) // slot) * slot
    return datetime.fromtimestamp(rounded, tz=moment.tzinfo)


def candidate_starts(booking, now):
    """
    Yield start times, earliest first. Soft preference: on the requested day we do not start before the
    farmer's preferred time. Hard limits: never in the past, never beyond the horizon or the 'needed by' date.
    """
    first_day = max(booking.requested_date, timezone.localtime(now).date())
    last_day = first_day + timedelta(days=settings.SCHEDULE_HORIZON_DAYS)
    if booking.needed_by:
        last_day = min(last_day, booking.needed_by)
    duration = timedelta(hours=float(booking.estimated_duration_hours))
    step = timedelta(minutes=settings.SCHEDULE_SLOT_MINUTES)

    day = first_day
    while day <= last_day:
        window_start, window_end = day_window(day)
        earliest = max(window_start, round_up_to_slot(now))
        if day == booking.requested_date and booking.preferred_time:
            earliest = max(earliest, timezone.make_aware(datetime.combine(day, booking.preferred_time)))
        if booking.service.billing_unit == Service.Unit.DAY:
            if earliest < window_end:  # small tools are handed over once a day, at the first open slot
                yield earliest
        else:
            start = earliest
            while start + duration <= window_end:
                yield start
                start += step
        day += timedelta(days=1)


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
@dataclass
class Plan:
    start: datetime
    end: datetime
    equipment: list = field(default_factory=list)
    operator: Operator | None = None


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


# ---------------------------------------------------------------- allocating one booking
@dataclass
class AllocationResult:
    booking: Booking
    scheduled: bool
    message: str
    plan: Plan | None = None

    def as_dict(self):
        data = {
            "booking": self.booking.id,
            "reference": self.booking.reference,
            "farmer_name": self.booking.farmer.name,
            "scheduled": self.scheduled,
            "message": self.message,
        }
        if self.plan:
            data.update(
                start=self.plan.start, end=self.plan.end,
                equipment=[f"{m.code} {m.name}" for m in self.plan.equipment],
                operator=self.plan.operator.name if self.plan.operator else None,
            )
        return data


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
    Concurrency protection #1: lock the candidate rows in a FIXED order (machines by id, then operators by id).
    A second allocation needing the same rows waits here, then re-reads the reservations and sees ours.
    Same order everywhere => no deadlocks. Protection #2 is the PostgreSQL exclusion constraint.
    """
    list(Equipment.objects.select_for_update().filter(category__in=categories).order_by("id"))
    list(Operator.objects.select_for_update().order_by("id"))


def allocate_booking(booking, fixed_start=None):
    """
    Try to schedule one pending booking. Returns an AllocationResult (never raises for 'no room');
    on success the booking is Scheduled and all its reservations exist - or nothing was written at all.
    """
    try:
        with transaction.atomic():
            booking = Booking.objects.select_for_update().select_related("service", "farmer").get(pk=booking.pk)
            if booking.status != Booking.Status.PENDING:
                raise BusinessError(f"Booking {booking.reference} is '{booking.status}', only pending bookings can be scheduled.", code="invalid_transition")

            service = booking.service
            _lock_resources(service.required_categories)

            machines_by_category = {
                c: list(Equipment.objects.filter(category=c, status=Equipment.Status.AVAILABLE).prefetch_related("compatible_tractors").order_by("code"))
                for c in service.required_categories
            }
            operators = list(Operator.objects.filter(is_active=True)) if service.operator_skill else []

            now = timezone.now()
            duration = timedelta(hours=float(booking.estimated_duration_hours))
            horizon_end = timezone.make_aware(datetime.combine(
                max(booking.requested_date, timezone.localdate()) + timedelta(days=settings.SCHEDULE_HORIZON_DAYS + 2), time(23, 59)))
            # One query: everything already reserved in the search range (read AFTER taking the locks).
            busy = load_busy_map(now - timedelta(days=1), horizon_end + duration)

            if fixed_start:
                window_start, window_end = day_window(timezone.localtime(fixed_start).date())
                too_late = service.billing_unit != Service.Unit.DAY and fixed_start + duration > window_end
                if fixed_start < now or fixed_start < window_start or too_late:
                    return AllocationResult(booking, False, (
                        f"{timezone.localtime(fixed_start):%d %b %H:%M} is outside working hours "
                        f"({settings.SCHEDULE_DAY_START_HOUR}:00-{settings.SCHEDULE_DAY_END_HOUR}:00) or in the past."))
            starts = [fixed_start] if fixed_start else candidate_starts(booking, now)
            for start in starts:
                plan = plan_for_slot(service, start, start + duration, busy, machines_by_category, operators)
                if plan:
                    _save_plan(booking, plan)
                    stamp = timezone.localtime(plan.start)
                    names = ", ".join(m.code for m in plan.equipment) + (f" + {plan.operator.name}" if plan.operator else "")
                    return AllocationResult(booking, True, f"Scheduled {stamp:%a %d %b, %H:%M} with {names}.", plan)

            reason = (f"The chosen time is not free for every required resource."
                      if fixed_start else explain_failure(booking, machines_by_category, operators))
            return AllocationResult(booking, False, reason)
    except IntegrityError:
        # The exclusion constraint caught a clash our own check missed (e.g. a write that skipped the locks).
        raise BusinessError("Another booking just took one of these resources. Please try again.", code="conflict")


def allocate_pending_bookings(booking_ids=None):
    """Batch run: first-come-first-served by booking creation time, each booking in its own transaction."""
    queue = Booking.objects.filter(status=Booking.Status.PENDING).order_by("created_at", "id")
    if booking_ids:
        queue = queue.filter(id__in=booking_ids)
    return [allocate_booking(b) for b in queue]
