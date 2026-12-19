"""
Field-work business rules. Views and the offline sync endpoint both call these functions, so an action behaves the
same whether it arrives live or replayed from a phone's queue.

Time vocabulary used everywhere:
  elapsed hours    = end - start (wall clock)
  downtime hours   = pauses / stuck / breakdown time (non-billable unless a manager authorises it)
  productive hours = elapsed - downtime
  engine hours     = meter_end - meter_start (what the machine's hour meter says)
  billable hours   = productive + downtime a manager marked billable;  approved_hours = manager's final figure
"""
import base64
import binascii
import io
import statistics
from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal

from django.core.files.base import ContentFile
from django.db import transaction
from django.utils import timezone
from PIL import Image
from rest_framework import status as http

from bookings import services as booking_services
from bookings.models import Booking, Service
from config.exceptions import BusinessError
from scheduling.models import Reservation

from .models import FuelLog, JobDowntime, JobExecution, JobPhoto
from .rules import rule

TWO = Decimal("0.01")
ONE = Decimal("0.1")


def q2(value):
    return Decimal(value).quantize(TWO, rounding=ROUND_HALF_UP)


def bad(message, code="validation_error", status_code=http.HTTP_400_BAD_REQUEST, details=None):
    return BusinessError(message, code=code, status_code=status_code, details=details)


# ---------------------------------------------------------------- lookups
def jobs_for_operator(operator):
    """Every booking this operator is assigned to (through the scheduler's reservations)."""
    return Booking.objects.filter(reservations__operator=operator).distinct()


def main_equipment(booking):
    """The main machine of a job: the same one booking completion adds engine hours to."""
    res = Reservation.objects.filter(booking=booking, equipment__isnull=False).select_related("equipment").order_by("id").first()
    return res.equipment if res else None


def clamp_time(at):
    """Client clocks can be wrong; a timestamp from the future is replaced by 'now'."""
    now = timezone.now()
    if at is None or at > now + timedelta(minutes=5):
        return now
    return at


# ---------------------------------------------------------------- images
def _check_image(fileobj, *, max_bytes, formats, label):
    size = getattr(fileobj, "size", None)
    if size is None:
        pos = fileobj.tell(); fileobj.seek(0, 2); size = fileobj.tell(); fileobj.seek(pos)
    if size > max_bytes:
        raise bad(f"{label} is too large ({size // 1000} KB, limit {max_bytes // 1000} KB).", "file_too_large", 413)
    if size == 0:
        raise bad(f"{label} is empty.", "file_invalid")
    try:
        fileobj.seek(0)
        img = Image.open(fileobj)
        fmt, (w, h) = img.format, img.size
        img.verify()
    except Exception:
        raise bad(f"{label} is not a valid image.", "file_invalid")
    if fmt not in formats:
        raise bad(f"{label} must be one of: {', '.join(sorted(formats))}.", "file_type")
    if w > 8000 or h > 8000:
        raise bad(f"{label} dimensions are too large.", "file_invalid")
    fileobj.seek(0)
    return fileobj


def check_photo(fileobj, label="Photo"):
    return _check_image(fileobj, max_bytes=rule("photo_max_bytes"), formats={"JPEG", "PNG", "WEBP"}, label=label)


def check_signature(fileobj):
    return _check_image(fileobj, max_bytes=rule("signature_max_bytes"), formats={"PNG"}, label="Signature")


def decode_data_url(data, name):
    """'data:image/png;base64,....' -> ContentFile (used by the offline queue, which stores photos as text)."""
    try:
        raw = data.split(",", 1)[1] if data.startswith("data:") else data
        content = base64.b64decode(raw, validate=True)
    except (binascii.Error, IndexError, ValueError):
        raise bad("Image data could not be read.", "file_invalid")
    if len(content) > max(rule("photo_max_bytes"), rule("signature_max_bytes")):
        raise bad("Image is too large.", "file_too_large", 413)
    return ContentFile(content, name=name)


# ---------------------------------------------------------------- core calculations
def recompute(execution):
    """Re-derive every hour figure from the raw records. Pure arithmetic on stored values, Decimal throughout."""
    downtimes = list(execution.downtimes.all())
    end = execution.end_at
    down_minutes = Decimal(0)
    billable_down = Decimal(0)
    for d in downtimes:
        minutes = Decimal(d.minutes)
        if d.is_open and end:
            minutes = Decimal(max(int(round((end - d.started_at).total_seconds() / 60)), 0))
        down_minutes += minutes
        if d.billable:
            billable_down += minutes
    execution.downtime_hours = q2(down_minutes / 60)
    if end:
        elapsed = Decimal((end - execution.start_at).total_seconds()) / 3600
        productive = max(elapsed - down_minutes / 60, Decimal(0))
        execution.productive_hours = q2(productive)
        execution.billable_hours = q2(productive + billable_down / 60)
    if execution.meter_start is not None and execution.meter_end is not None:
        execution.engine_hours = q2(execution.meter_end - execution.meter_start)
    return execution


def authorised_quantity(execution):
    """The quantity that goes on the invoice, in the service's billing unit."""
    booking = execution.booking
    unit = booking.service.billing_unit
    if unit == Service.Unit.HOUR:
        value = execution.approved_hours if execution.approved_hours is not None else execution.billable_hours
    elif unit == Service.Unit.ACRE:
        value = execution.approved_acres if execution.approved_acres is not None else execution.actual_acres
    else:
        value = booking.quantity  # tools are billed per day by the tool-rental module
    return q2(value or 0)


def compare_area(execution):
    """Neutral recorded-vs-declared comparison. Never decides anything: it only flags for a manager."""
    booking = execution.booking
    field = booking.field
    ref, label = None, ""
    if field and field.mapped_acres:
        ref, label = field.mapped_acres, "mapped"
    elif field:
        ref, label = field.declared_acres, "declared"
    elif booking.service.billing_unit == Service.Unit.ACRE:
        ref, label = booking.quantity, "booked"
    execution.reference_acres = ref
    execution.area_difference_pct = None
    if ref and execution.actual_acres:
        pct = (execution.actual_acres - ref) / ref * 100
        execution.area_difference_pct = pct.quantize(ONE, rounding=ROUND_HALF_UP)
        if abs(pct) > Decimal(rule("acre_dispute_pct")):
            execution.needs_review = True
            execution.review_reason = (
                f"Recorded area {execution.actual_acres} acres differs from the {label} area {ref} acres "
                f"by {abs(execution.area_difference_pct)}%. A manager needs to confirm the billable area."
            )


# ---------------------------------------------------------------- job lifecycle
def _own_execution(execution_id):
    return JobExecution.objects.select_for_update(of=("self",)).select_related("booking__service", "booking__field", "booking__farmer").get(pk=execution_id)


@transaction.atomic
def start_job(booking, operator, *, meter_start, at=None):
    booking = Booking.objects.select_for_update().select_related("service").get(pk=booking.pk)
    existing = JobExecution.objects.filter(booking=booking).first()
    if existing:
        return existing  # retry / replay: already started
    if booking.status in (Booking.Status.COMPLETED, Booking.Status.CANCELLED):
        raise BusinessError(f"This job is already {booking.status}.", code="job_closed")
    if meter_start is None:
        raise bad("Enter the hour-meter reading before starting.")
    if meter_start < 0:
        raise bad("Meter reading cannot be negative.")
    at = clamp_time(at)
    if booking.status == Booking.Status.SCHEDULED:
        booking_services.start_booking(booking, meter_start=meter_start)
    elif booking.status != Booking.Status.IN_PROGRESS:
        raise BusinessError(f"This job is not scheduled yet (status: {booking.status}).", code="invalid_transition")
    booking = Booking.objects.get(pk=booking.pk)
    booking.started_at = at
    booking.meter_start = meter_start
    booking.save(update_fields=["started_at", "meter_start"])
    return JobExecution.objects.create(
        booking=booking, operator=operator, equipment=main_equipment(booking), start_at=at, meter_start=meter_start,
    )


@transaction.atomic
def pause_job(execution, *, reason="", at=None):
    execution = _own_execution(execution.pk)
    if execution.status == JobExecution.Status.PAUSED:
        return execution
    if execution.status != JobExecution.Status.RUNNING:
        raise BusinessError("Only a running job can be paused.", code="not_running")
    at = max(clamp_time(at), execution.start_at)
    JobDowntime.objects.create(execution=execution, started_at=at, reason=(reason or "Paused")[:200])
    execution.status = JobExecution.Status.PAUSED
    execution.save(update_fields=["status", "updated_at"])
    return execution


def _close_open_downtime(execution, at):
    for d in execution.downtimes.filter(ended_at__isnull=True, started_at__isnull=False):
        end = max(at, d.started_at)
        d.ended_at = end
        d.minutes = int(round((end - d.started_at).total_seconds() / 60))
        d.save(update_fields=["ended_at", "minutes"])


@transaction.atomic
def resume_job(execution, *, at=None):
    execution = _own_execution(execution.pk)
    if execution.status == JobExecution.Status.RUNNING:
        return execution
    if execution.status != JobExecution.Status.PAUSED:
        raise BusinessError("Only a paused job can be resumed.", code="not_paused")
    _close_open_downtime(execution, clamp_time(at))
    execution.status = JobExecution.Status.RUNNING
    execution.save(update_fields=["status", "updated_at"])
    return execution


@transaction.atomic
def add_downtime(execution, *, minutes, reason, at=None):
    execution = _own_execution(execution.pk)
    if execution.status == JobExecution.Status.VERIFIED:
        raise BusinessError("This job has been verified; ask the office to change it.", code="job_closed")
    if minutes <= 0 or minutes > rule("max_downtime_minutes"):
        raise bad("Downtime must be between 1 minute and 24 hours.")
    JobDowntime.objects.create(execution=execution, minutes=minutes, reason=(reason or "Downtime")[:200])
    if execution.end_at:  # already finished: refresh the figures and the invoice basis
        recompute(execution)
        execution.save()
    return execution


@transaction.atomic
def complete_work(execution, *, meter_end, actual_acres=None, notes="", downtime_minutes=0, downtime_reason="", at=None):
    execution = _own_execution(execution.pk)
    if execution.status in (JobExecution.Status.COMPLETED, JobExecution.Status.DISPUTED, JobExecution.Status.VERIFIED):
        return execution  # idempotent: finishing twice never changes anything
    booking = execution.booking
    if meter_end is None:
        raise bad("Enter the end hour-meter reading.")
    if execution.meter_start is not None and meter_end < execution.meter_start:
        raise bad(f"End meter ({meter_end}) cannot be lower than the start meter ({execution.meter_start}).", "meter_backwards")
    if actual_acres is not None and actual_acres <= 0:
        raise bad("Area covered must be greater than zero.")
    if booking.service.billing_unit == Service.Unit.ACRE and not actual_acres:
        raise bad("Enter the area covered (acres) - this service is billed per acre.")
    at = max(clamp_time(at), execution.start_at + timedelta(seconds=1))
    _close_open_downtime(execution, at)
    if downtime_minutes:
        if downtime_minutes < 0 or downtime_minutes > rule("max_downtime_minutes"):
            raise bad("Downtime must be between 1 minute and 24 hours.")
        JobDowntime.objects.create(execution=execution, minutes=downtime_minutes, reason=(downtime_reason or "Downtime")[:200])
    execution.end_at, execution.meter_end, execution.actual_acres = at, meter_end, actual_acres
    execution.notes = notes
    execution.downtime_reason = (downtime_reason or "")[:200]
    recompute(execution)
    compare_area(execution)
    if authorised_quantity(execution) <= 0:
        execution.needs_review = True
        execution.review_reason = execution.review_reason or "No billable quantity was recorded. A manager needs to review this job."
    execution.status = JobExecution.Status.DISPUTED if execution.needs_review else JobExecution.Status.COMPLETED
    execution.save()
    _finalise_if_ready(execution)
    return execution


def _finalise_if_ready(execution):
    """Bill the job once the farmer has confirmed AND nothing needs a manager's eyes. Safe to call repeatedly."""
    if execution.needs_review or not execution.farmer_confirmed or execution.end_at is None:
        return
    booking = execution.booking
    if booking.status != Booking.Status.IN_PROGRESS:
        return
    booking_services.complete_booking(
        booking, actual_quantity=authorised_quantity(execution), actual_start=execution.start_at, actual_end=execution.end_at,
        meter_start=execution.meter_start, meter_end=execution.meter_end, completion_notes=execution.notes,
    )


@transaction.atomic
def confirm_farmer(execution, *, name, signature=None, at=None):
    execution = _own_execution(execution.pk)
    if execution.end_at is None:
        raise BusinessError("Finish the job before asking the farmer to confirm.", code="not_finished")
    if execution.farmer_confirmed:
        return execution  # idempotent
    name = (name or "").strip()
    if not name:
        raise bad("Enter the farmer's name to confirm.")
    if signature is not None:
        check_signature(signature)
        execution.signature_data.save(f"sig-{execution.pk}.png", signature, save=False)
    execution.farmer_confirmed = True
    execution.confirmed_by_name = name[:120]
    execution.confirmed_at = clamp_time(at)
    execution.save()
    _finalise_if_ready(execution)
    return execution


@transaction.atomic
def add_photo(execution, *, image, kind=JobPhoto.Kind.OTHER, at=None):
    check_photo(image)
    return JobPhoto.objects.create(execution=execution, image=image, kind=kind, taken_at=clamp_time(at))


def report_breakdown_for_job(booking, *, user, execution, description, severity="major", lat=None, lon=None, photo=None, at=None):
    """Raise a breakdown incident through the fleet module, then pause the running job (stoppage is downtime)."""
    try:
        from fleet.services import report_breakdown
    except ImportError:
        raise BusinessError("The breakdown module is not available on this server yet.", code="breakdown_unavailable",
                            status_code=http.HTTP_503_SERVICE_UNAVAILABLE)
    equipment = (execution.equipment if execution else None) or main_equipment(booking)
    if equipment is None:
        raise bad("This job has no machine to report a breakdown for.")
    if photo is not None:
        check_photo(photo, "Breakdown photo")
    incident = report_breakdown(equipment.id, user, description, severity, lat=lat, lon=lon, photo=photo)
    if execution and execution.status == JobExecution.Status.RUNNING:
        pause_job(execution, reason=f"Breakdown: {description[:150]}", at=at)
    return incident


# ---------------------------------------------------------------- manager verification
@transaction.atomic
def verify_execution(execution, manager, *, approved_hours=None, approved_acres=None, accept=None, downtime=(), note=""):
    """Manager decision: which downtime is billable, final hours/acres. This is the quantity the invoice follows."""
    execution = _own_execution(execution.pk)
    if execution.end_at is None:
        raise BusinessError("The operator has not finished this job yet.", code="job_not_finished")
    unit = execution.booking.service.billing_unit
    changed = False
    for decision in downtime:
        row = execution.downtimes.filter(pk=decision["id"]).first()
        if row is None:
            raise bad(f"Downtime entry {decision['id']} does not belong to this job.")
        row.billable = bool(decision["billable"])
        row.authorised_by, row.authorised_at = (manager, timezone.now()) if row.billable else (None, None)
        row.save(update_fields=["billable", "authorised_by", "authorised_at"])
        changed = True
    recompute(execution)
    if unit == Service.Unit.HOUR:
        execution.approved_hours = approved_hours if approved_hours is not None else execution.billable_hours
        if changed and approved_hours is None:
            execution.approved_hours = execution.billable_hours
    elif unit == Service.Unit.ACRE:
        if approved_acres is not None:
            execution.approved_acres = approved_acres
        elif accept == "declared" and execution.reference_acres:
            execution.approved_acres = execution.reference_acres
        else:
            execution.approved_acres = execution.actual_acres
        if execution.approved_acres is None or execution.approved_acres <= 0:
            raise bad("Approved area must be greater than zero.")
    if approved_hours is not None and unit != Service.Unit.HOUR:
        execution.approved_hours = approved_hours
    quantity = authorised_quantity(execution)
    if quantity <= 0:
        raise bad("The authorised quantity must be greater than zero.")
    execution.status = JobExecution.Status.VERIFIED
    execution.needs_review = False
    execution.verified_by, execution.verified_at, execution.verification_note = manager, timezone.now(), note[:300]
    execution.save()
    booking = Booking.objects.select_for_update().get(pk=execution.booking_id)
    if booking.status == Booking.Status.IN_PROGRESS:
        booking_services.complete_booking(
            booking, actual_quantity=quantity, actual_start=execution.start_at, actual_end=execution.end_at,
            meter_start=execution.meter_start, meter_end=execution.meter_end, completion_notes=execution.notes,
        )
    elif booking.status == Booking.Status.COMPLETED:
        _adjust_invoice(booking, quantity)
    else:
        raise BusinessError(f"Booking is {booking.status}; nothing to verify.", code="invalid_transition")
    return execution


def _adjust_invoice(booking, quantity):
    """Verification after an automatic bill: re-base the invoice on the authorised quantity (never below what was paid)."""
    from finance.models import Invoice
    from finance.services import compute_totals, refresh_status

    invoice = Invoice.objects.select_for_update().filter(booking=booking).first()
    if invoice:
        base = booking_services.money(quantity * booking.agreed_rate)
        if base != invoice.base_amount:
            invoice.base_amount = base
            invoice.tax_amount, invoice.total_amount = compute_totals(invoice)
            if invoice.total_amount < invoice.amount_paid:
                raise BusinessError(
                    f"The authorised amount (Rs {invoice.total_amount}) is below what the farmer already paid "
                    f"(Rs {invoice.amount_paid}). Record a credit note / refund first.",
                    code="below_paid", details={"paid": str(invoice.amount_paid)},
                )
            refresh_status(invoice)
            invoice.save(update_fields=["base_amount", "tax_amount", "total_amount", "status"])
    booking.actual_quantity = quantity
    booking.save(update_fields=["actual_quantity"])


# ---------------------------------------------------------------- fuel
def default_price(equipment):
    last = FuelLog.objects.filter(equipment=equipment).order_by("-filled_at").first()
    return last.cost_per_litre if last else Decimal(rule("fuel_default_price"))


@transaction.atomic
def record_fuel(*, equipment, litres, cost_per_litre=None, total_cost=None, meter_reading=None, booking=None, operator=None,
                filled_at=None, receipt_photo=None, receipt_reference="", notes=""):
    if litres is None or litres <= 0:
        raise bad("Litres must be greater than zero.")
    if litres > 500:
        raise bad("Litres looks too high for one fill (limit 500). Check the figure.")
    if meter_reading is not None and meter_reading < 0:
        raise bad("Meter reading cannot be negative.")
    if cost_per_litre is None and total_cost is not None:
        cost_per_litre = (total_cost / litres).quantize(TWO, rounding=ROUND_HALF_UP)
    if cost_per_litre is None:
        cost_per_litre = default_price(equipment)
    if cost_per_litre <= 0:
        raise bad("Price per litre must be greater than zero.")
    derived = q2(litres * cost_per_litre)
    if total_cost is not None and abs(q2(total_cost) - derived) > Decimal("1.00"):
        raise bad(f"Total ₹{total_cost} does not match {litres} L x ₹{cost_per_litre} = ₹{derived}.", "total_mismatch")
    if receipt_photo is not None:
        check_photo(receipt_photo, "Receipt photo")
    if booking is not None and not booking.reservations.filter(equipment=equipment).exists():
        raise bad("That machine is not on this job.")
    return FuelLog.objects.create(
        equipment=equipment, booking=booking, operator=operator, filled_at=clamp_time(filled_at), litres=litres,
        cost_per_litre=cost_per_litre, total_cost=derived, meter_reading=meter_reading, receipt_photo=receipt_photo,
        receipt_reference=receipt_reference[:60], notes=notes[:250],
    )


def analyse_machine_fuel(logs):
    """
    logs: one machine's fills in any order. Returns (stats, flags) where flags = {log_id: [ {rule, message} ]}.
    Consumption between two fills = litres in the LATER fill / engine hours between the two meter readings
    (assumes fill-to-full; it is an indicator for review, not proof of anything).
    """
    logs = sorted(logs, key=lambda l: (l.filled_at, l.id))
    flags, rates, rows = {}, [], []
    total_l, total_hours, spend = Decimal(0), Decimal(0), Decimal(0)
    prev = None
    for log in logs:
        spend += log.total_cost
        hours = rate = None
        if prev and log.meter_reading is not None and prev.meter_reading is not None:
            hours = log.meter_reading - prev.meter_reading
            if hours > 0:
                rate = log.litres / hours
                rates.append((log, rate))
                total_l += log.litres
                total_hours += hours
        rows.append((log, prev, hours, rate))
        prev = log
    spike_pct = Decimal(str(rule("fuel_spike_pct")))
    for log, previous, hours, rate in rows:
        found = []
        if rate is not None and len(rates) >= rule("fuel_min_samples"):
            others = [r for l, r in rates if l.id != log.id]
            median = Decimal(str(statistics.median(float(r) for r in others)))
            if median > 0 and rate > median * (1 + spike_pct / 100):
                found.append({"rule": "consumption_spike", "message": (
                    f"For review: {rate:.1f} L per engine hour is {((rate / median - 1) * 100):.0f}% above this machine's "
                    f"usual {median:.1f} L/h (rule: more than {spike_pct}% above its own median).")})
        if previous is not None:
            gap_h = (log.filled_at - previous.filled_at).total_seconds() / 3600
            if gap_h <= rule("fuel_repeat_window_hours") and hours is not None and hours < Decimal(str(rule("fuel_repeat_min_hours"))):
                found.append({"rule": "repeat_fill", "message": (
                    f"For review: filled again {gap_h:.0f} h after the previous fill with only {max(hours, 0)} engine hours in between "
                    f"(rule: two fills within {rule('fuel_repeat_window_hours')} h and under {rule('fuel_repeat_min_hours')} engine hour).")})
        if found:
            flags[log.id] = found
    stats = {
        "fills": len(logs), "litres": sum((l.litres for l in logs), Decimal(0)), "spend": spend,
        "metered_litres": total_l, "metered_hours": total_hours,
        "litres_per_hour": (total_l / total_hours) if total_hours > 0 else None,
        "cost_per_hour": (sum((l.total_cost for l, _, h, r in rows if r is not None), Decimal(0)) / total_hours) if total_hours > 0 else None,
    }
    return stats, flags
