"""
Operator wages. One WageEntry per (operator, job) - a DB unique constraint - so the same approved work
can never be paid twice. Hours come from the verified field record when the field-operations module has one,
otherwise from the job's recorded start/end times.
"""
from datetime import datetime, time, timedelta
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import Count, DecimalField, Q, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone
from rest_framework import status as http

from bookings.models import Booking
from bookings.services import money
from config.exceptions import BusinessError
from scheduling.models import Reservation

from .models import FinanceSetting, PayPeriod, WageEntry

HOURS = Decimal("0.01")


def split_overtime(hours_already_today, hours, threshold):
    """
    Regular/overtime split for one job. Hours beyond `threshold` per operator per day are overtime.
    Pure Decimal arithmetic: split_overtime(6, 4, 8) -> (2.00 regular, 2.00 overtime).
    """
    hours, already, threshold = Decimal(hours), Decimal(hours_already_today), Decimal(threshold)
    regular_room = max(threshold - already, Decimal("0"))
    regular = min(hours, regular_room)
    return regular.quantize(HOURS), (hours - regular).quantize(HOURS)


def wage_amount(rate, regular, overtime, multiplier):
    return money(Decimal(rate) * (Decimal(regular) + Decimal(overtime) * Decimal(multiplier)))


def approved_hours(booking):
    """(hours, source). Prefer the field-ops record's approved_hours (if that model exists), else actual start->end."""
    ex = getattr(booking, "execution", None)
    if ex is not None and getattr(ex, "approved_hours", None):
        return Decimal(ex.approved_hours).quantize(HOURS), WageEntry.Source.EXECUTION
    if booking.actual_start and booking.actual_end and booking.actual_end > booking.actual_start:
        secs = Decimal(str((booking.actual_end - booking.actual_start).total_seconds()))
        return (secs / Decimal("3600")).quantize(HOURS), WageEntry.Source.BOOKING_TIMES
    return None, None


def _work_date(booking):
    moment = booking.actual_start or booking.actual_end or booking.completed_at
    return timezone.localtime(moment).date() if moment else None


@transaction.atomic
def generate_wages(period):
    """Idempotent: creates entries for completed jobs in the period that have no wage entry yet."""
    period = PayPeriod.objects.select_for_update().get(pk=period.pk)
    if period.status != PayPeriod.Status.OPEN:
        raise BusinessError("This pay period is already approved; open a new period for later work.", code="period_locked")
    cfg = FinanceSetting.get()
    tz = timezone.get_current_timezone()
    lo = timezone.make_aware(datetime.combine(period.start, time.min), tz)
    hi = timezone.make_aware(datetime.combine(period.end + timedelta(days=1), time.min), tz)
    bookings = Booking.objects.filter(status=Booking.Status.COMPLETED, actual_end__gte=lo, actual_end__lt=hi).order_by("actual_start")
    created, skipped, existing = [], [], 0
    for booking in bookings:
        operators = {}
        for res in Reservation.objects.filter(booking=booking, operator__isnull=False).select_related("operator"):
            operators[res.operator_id] = res.operator
        for op in operators.values():
            if WageEntry.objects.filter(operator=op, booking=booking).exists():
                existing += 1
                continue
            hours, source = approved_hours(booking)
            if hours is None or hours <= 0:
                skipped.append({"booking": booking.reference, "operator": op.name, "reason": "No approved hours (job has no valid start/end)."})
                continue
            if not op.wage_rate:
                skipped.append({"booking": booking.reference, "operator": op.name, "reason": "Operator has no hourly wage rate set."})
                continue
            day = _work_date(booking)
            already = WageEntry.objects.filter(operator=op, work_date=day).aggregate(
                h=Coalesce(Sum("approved_hours"), Decimal("0"), output_field=DecimalField())
            )["h"]
            regular, overtime = split_overtime(already, hours, cfg.overtime_after_hours_per_day)
            try:
                with transaction.atomic():
                    entry = WageEntry.objects.create(
                        period=period, operator=op, booking=booking, work_date=day, approved_hours=hours,
                        regular_hours=regular, overtime_hours=overtime, rate=op.wage_rate,
                        overtime_multiplier=cfg.overtime_multiplier,
                        amount=wage_amount(op.wage_rate, regular, overtime, cfg.overtime_multiplier), source=source,
                    )
            except IntegrityError:  # another request created it first: the unique constraint did its job
                existing += 1
                continue
            created.append(entry)
    return {"created": created, "skipped": skipped, "existing": existing}


@transaction.atomic
def approve_period(period):
    period = PayPeriod.objects.select_for_update().get(pk=period.pk)
    if period.status != PayPeriod.Status.OPEN:
        raise BusinessError("Only an open period can be approved.", code="invalid_transition")
    entries = WageEntry.objects.filter(period=period, status=WageEntry.Status.PENDING)
    if not entries.exists():
        raise BusinessError("There are no wage entries to approve. Generate wages first.", code="nothing_to_approve")
    entries.update(status=WageEntry.Status.APPROVED)
    period.status, period.approved_at = PayPeriod.Status.APPROVED, timezone.now()
    period.save(update_fields=["status", "approved_at"])
    return period


@transaction.atomic
def pay_period(period, *, method, reference="", operator=None):
    """Mark approved entries paid (all, or one operator's). The period turns 'paid' when nothing approved is left."""
    period = PayPeriod.objects.select_for_update().get(pk=period.pk)
    if period.status == PayPeriod.Status.OPEN:
        raise BusinessError("Approve the period before paying wages.", code="invalid_transition")
    entries = WageEntry.objects.select_for_update().filter(period=period, status=WageEntry.Status.APPROVED)
    if operator is not None:
        entries = entries.filter(operator=operator)
    ids = list(entries.values_list("id", flat=True))
    if not ids:
        raise BusinessError("No approved, unpaid wage entries to pay.", code="nothing_to_pay")
    WageEntry.objects.filter(id__in=ids).update(
        status=WageEntry.Status.PAID, paid_at=timezone.now(), payment_method=method, payment_reference=reference,
    )
    if not WageEntry.objects.filter(period=period, status=WageEntry.Status.APPROVED).exists():
        period.status = PayPeriod.Status.PAID
        period.save(update_fields=["status"])
    return len(ids)


def period_summary(period):
    """Per-operator totals for one period."""
    rows = (
        WageEntry.objects.filter(period=period)
        .values("operator_id", "operator__name", "operator__wage_rate")
        .annotate(jobs=Count("id"), hours=Sum("approved_hours"), regular=Sum("regular_hours"), overtime=Sum("overtime_hours"), earned=Sum("amount"),
                  paid=Coalesce(Sum("amount", filter=Q(status="paid")), Decimal("0"), output_field=DecimalField()))
        .order_by("operator__name")
    )
    result = [{
        "operator_id": r["operator_id"], "operator": r["operator__name"], "wage_rate": r["operator__wage_rate"], "jobs": r["jobs"],
        "hours": r["hours"], "regular_hours": r["regular"], "overtime_hours": r["overtime"], "amount": r["earned"],
        "paid": r["paid"], "unpaid": r["earned"] - r["paid"],
    } for r in rows]
    return {
        "operators": result,
        "total_amount": sum((r["amount"] for r in result), Decimal("0")),
        "total_hours": sum((r["hours"] for r in result), Decimal("0")),
        "total_paid": sum((r["paid"] for r in result), Decimal("0")),
    }


def operator_earnings(operator):
    entries = WageEntry.objects.filter(operator=operator).select_related("booking__service", "period").order_by("-work_date")
    agg = entries.aggregate(
        earned=Coalesce(Sum("amount"), Decimal("0"), output_field=DecimalField()),
        paid=Coalesce(Sum("amount", filter=Q(status="paid")), Decimal("0"), output_field=DecimalField()),
        hours=Coalesce(Sum("approved_hours"), Decimal("0"), output_field=DecimalField()),
    )
    return entries, agg
