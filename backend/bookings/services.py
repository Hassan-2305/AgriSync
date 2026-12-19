"""
Booking business rules. Views call these functions; they never change booking status directly.
Everything that touches several tables runs inside transaction.atomic().
"""
from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal

from django.conf import settings
from django.db import transaction
from django.utils import timezone
from rest_framework import status as http

from config.exceptions import BusinessError

from .models import Booking, Service

TWO_PLACES = Decimal("0.01")

# Allowed status changes. Anything not listed here is rejected by ensure_transition().
ALLOWED_TRANSITIONS = {
    Booking.Status.PENDING: {Booking.Status.SCHEDULED, Booking.Status.CANCELLED},
    Booking.Status.SCHEDULED: {Booking.Status.IN_PROGRESS, Booking.Status.CANCELLED},
    Booking.Status.IN_PROGRESS: {Booking.Status.COMPLETED},
    Booking.Status.COMPLETED: set(),
    Booking.Status.CANCELLED: set(),
}


def ensure_transition(booking, new_status):
    if new_status not in ALLOWED_TRANSITIONS[booking.status]:
        raise BusinessError(
            f"Cannot move booking {booking.reference} from '{booking.status}' to '{new_status}'.",
            code="invalid_transition",
        )


def money(value):
    return Decimal(value).quantize(TWO_PLACES, rounding=ROUND_HALF_UP)


def working_day_hours():
    return settings.SCHEDULE_DAY_END_HOUR - settings.SCHEDULE_DAY_START_HOUR


def compute_pricing(service, quantity, rate=None):
    """Return (estimated_duration_hours, estimated_amount). Decimal everywhere - never float for money."""
    quantity = Decimal(quantity)
    rate = service.unit_price if rate is None else Decimal(rate)
    if quantity <= 0:
        raise BusinessError("Quantity must be greater than zero.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)

    if service.billing_unit == Service.Unit.HOUR:
        duration = quantity
    elif service.billing_unit == Service.Unit.ACRE:
        duration = quantity / (service.acres_per_hour or Decimal("1"))
    else:  # per day: the tool is held for whole 24-hour days
        duration = quantity * 24
    duration = duration.quantize(TWO_PLACES, rounding=ROUND_HALF_UP)

    # A single machine job must fit in one working day (multi-day jobs are Phase 2).
    if service.billing_unit != Service.Unit.DAY and duration > working_day_hours():
        raise BusinessError(
            f"This job needs about {duration} hours but a working day is {working_day_hours()} hours. "
            "Split it into smaller bookings.",
            code="validation_error", status_code=http.HTTP_400_BAD_REQUEST,
        )
    if service.billing_unit == Service.Unit.DAY and quantity > 14:
        raise BusinessError("Small tools can be booked for at most 14 days.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    return duration, money(quantity * rate)


def describe_requirements(service):
    """Human-readable list of what a service reserves (shown in the booking form)."""
    from equipment.models import Category

    labels = dict(Category.choices)
    items = [labels[c] for c in service.required_categories]
    if service.operator_skill:
        items.append(f"Operator skilled in {labels[service.operator_skill].lower()}")
    return items


@transaction.atomic
def create_booking(*, farmer, service, requested_date, quantity, preferred_time=None, needed_by=None, notes="", allow_past=False,
                   agreed_rate=None, field=None, urgency=0, urgency_reason=""):
    if not farmer.is_active:
        raise BusinessError("This farmer is deactivated.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    if not service.is_active:
        raise BusinessError("This service is not currently offered.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    if not allow_past and requested_date < timezone.localdate():
        raise BusinessError("Requested date cannot be in the past.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    if needed_by and needed_by < requested_date:
        raise BusinessError("'Needed by' cannot be before the requested date.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)

    # agreed_rate (optional): a negotiated price (e.g. a farmer group's rate), snapshotted onto the booking.
    rate = service.unit_price if agreed_rate is None else Decimal(agreed_rate)
    duration, amount = compute_pricing(service, quantity, rate)
    booking = Booking.objects.create(field=field, urgency=urgency, urgency_reason=urgency_reason,
        farmer=farmer, service=service, requested_date=requested_date, preferred_time=preferred_time,
        needed_by=needed_by, quantity=quantity, estimated_duration_hours=duration,
        agreed_rate=rate, estimated_amount=amount, notes=notes,
    )
    booking.reference = f"BK-{booking.pk:05d}"  # human-friendly, derived from the primary key
    booking.save(update_fields=["reference"])
    return booking


@transaction.atomic
def update_pending_booking(booking, *, farmer, service, requested_date, quantity, preferred_time, needed_by, notes):
    booking = Booking.objects.select_for_update().get(pk=booking.pk)
    if booking.status != Booking.Status.PENDING:
        raise BusinessError("Only pending bookings can be edited. Cancel and re-book instead.", code="invalid_transition")
    rate = booking.agreed_rate if service.pk == booking.service_id else service.unit_price
    duration, amount = compute_pricing(service, quantity, rate)
    if needed_by and needed_by < requested_date:
        raise BusinessError("'Needed by' cannot be before the requested date.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    booking.farmer, booking.service = farmer, service
    booking.requested_date, booking.preferred_time, booking.needed_by = requested_date, preferred_time, needed_by
    booking.quantity, booking.estimated_duration_hours = quantity, duration
    booking.agreed_rate, booking.estimated_amount, booking.notes = rate, amount, notes
    booking.save()
    return booking


@transaction.atomic
def cancel_booking(booking):
    """Cancel a pending/scheduled booking and release every reservation it held."""
    from scheduling.models import Reservation

    booking = Booking.objects.select_for_update().get(pk=booking.pk)
    ensure_transition(booking, Booking.Status.CANCELLED)
    Reservation.objects.filter(booking=booking).delete()
    booking.status = Booking.Status.CANCELLED
    booking.scheduled_start = booking.scheduled_end = None
    booking.save(update_fields=["status", "scheduled_start", "scheduled_end"])
    return booking


@transaction.atomic
def start_booking(booking, meter_start=None):
    booking = Booking.objects.select_for_update().get(pk=booking.pk)
    ensure_transition(booking, Booking.Status.IN_PROGRESS)
    booking.status = Booking.Status.IN_PROGRESS
    booking.started_at = timezone.now()
    if meter_start is not None:
        booking.meter_start = meter_start
    booking.save(update_fields=["status", "started_at", "meter_start"])
    return booking


@transaction.atomic
def complete_booking(booking, *, actual_quantity, actual_start=None, actual_end=None,
                     meter_start=None, meter_end=None, completion_notes=""):
    """
    Finish a job and bill it from the CONFIRMED quantity at the rate agreed when it was booked.
    Safe to retry: a booking that is already completed just returns its existing invoice.
    """
    from finance.services import create_invoice_for_booking
    from scheduling.models import Reservation

    booking = Booking.objects.select_for_update().select_related("service", "farmer").get(pk=booking.pk)
    if booking.status == Booking.Status.COMPLETED:
        return booking  # idempotent retry: no second invoice
    ensure_transition(booking, Booking.Status.COMPLETED)

    actual_quantity = Decimal(actual_quantity)
    if actual_quantity <= 0:
        raise BusinessError("Billable quantity must be greater than zero.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    actual_start = actual_start or booking.started_at or booking.scheduled_start
    actual_end = actual_end or timezone.now()
    if actual_start and actual_end <= actual_start:
        raise BusinessError("Actual end time must be after the start time.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    meter_start = meter_start if meter_start is not None else booking.meter_start
    if meter_start is not None and meter_end is not None and meter_end < meter_start:
        raise BusinessError("End meter reading cannot be lower than the start reading.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)

    booking.status = Booking.Status.COMPLETED
    booking.completed_at = timezone.now()
    booking.actual_quantity, booking.actual_start, booking.actual_end = actual_quantity, actual_start, actual_end
    booking.meter_start, booking.meter_end, booking.completion_notes = meter_start, meter_end, completion_notes
    booking.save()

    # Add the metered hours to the main machine's engine-hour counter (drives service reminders).
    if meter_start is not None and meter_end is not None:
        main_machine = (
            Reservation.objects.filter(booking=booking, equipment__isnull=False)
            .select_related("equipment").order_by("id").first()
        )
        if main_machine and main_machine.equipment.engine_hours is not None:
            machine = main_machine.equipment
            machine.engine_hours += meter_end - meter_start
            machine.save(update_fields=["engine_hours"])

    create_invoice_for_booking(booking)
    _recommend_residue_followup(booking)
    return booking


def _recommend_residue_followup(booking):
    """Harvest -> residue management: recommend a straw-reaper booking (idempotent; must never block completion)."""
    import logging

    from .followups import recommend_followup

    try:
        with transaction.atomic():
            recommend_followup(booking)
    except Exception:
        logging.getLogger(__name__).exception("Could not create the harvest follow-up for %s", booking.reference)
