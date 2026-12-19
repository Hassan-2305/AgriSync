"""
The single place where an operator action (live API call OR replayed from the offline queue) is validated and applied.
Each operation = (input serializer, handler). Handlers return nothing; callers re-read the job afterwards.
"""
from decimal import Decimal

from django.utils import timezone
from rest_framework import serializers

from config.exceptions import BusinessError

from . import services
from .models import JobExecution, JobPhoto


class _Base(serializers.Serializer):
    at = serializers.DateTimeField(required=False, allow_null=True, help_text="When it happened on the phone (offline replays)")


class _ImageMixin(serializers.Serializer):
    def _image(self, attrs, file_key, data_key, name):
        f = attrs.pop(file_key, None)
        data = attrs.pop(data_key, None)
        if f is None and data:
            f = services.decode_data_url(data, name)
        attrs[file_key] = f
        return attrs


class StartIn(_Base):
    meter_start = serializers.DecimalField(max_digits=8, decimal_places=1, min_value=Decimal("0"))


class ReasonIn(_Base):
    reason = serializers.CharField(required=False, allow_blank=True, max_length=200, default="")


class ResumeIn(_Base):
    pass


class DowntimeIn(_Base):
    minutes = serializers.IntegerField(min_value=1, max_value=24 * 60)
    reason = serializers.CharField(max_length=200, allow_blank=True, default="")


class FuelIn(_ImageMixin, _Base):
    litres = serializers.DecimalField(max_digits=7, decimal_places=2, min_value=Decimal("0.01"))
    meter_reading = serializers.DecimalField(max_digits=8, decimal_places=1, min_value=Decimal("0"), required=False, allow_null=True)
    equipment = serializers.IntegerField(required=False, allow_null=True)
    receipt_reference = serializers.CharField(max_length=60, required=False, allow_blank=True, default="")
    notes = serializers.CharField(max_length=250, required=False, allow_blank=True, default="")
    receipt_photo = serializers.ImageField(required=False, allow_null=True)
    receipt_data = serializers.CharField(required=False, allow_blank=True, allow_null=True)

    def validate(self, attrs):
        return self._image(attrs, "receipt_photo", "receipt_data", "receipt.jpg")


class BreakdownIn(_ImageMixin, _Base):
    description = serializers.CharField(max_length=500)
    severity = serializers.ChoiceField(choices=["minor", "major", "critical"], default="major")
    lat = serializers.FloatField(required=False, allow_null=True, min_value=-90, max_value=90)
    lon = serializers.FloatField(required=False, allow_null=True, min_value=-180, max_value=180)
    photo = serializers.ImageField(required=False, allow_null=True)
    photo_data = serializers.CharField(required=False, allow_blank=True, allow_null=True)

    def validate(self, attrs):
        return self._image(attrs, "photo", "photo_data", "breakdown.jpg")


class CompleteIn(_Base):
    meter_end = serializers.DecimalField(max_digits=8, decimal_places=1, min_value=Decimal("0"))
    actual_acres = serializers.DecimalField(max_digits=8, decimal_places=2, min_value=Decimal("0.01"), required=False, allow_null=True)
    notes = serializers.CharField(required=False, allow_blank=True, default="")
    downtime_minutes = serializers.IntegerField(required=False, min_value=0, max_value=24 * 60, default=0)
    downtime_reason = serializers.CharField(required=False, allow_blank=True, max_length=200, default="")


class ConfirmIn(_ImageMixin, _Base):
    name = serializers.CharField(max_length=120)
    signature = serializers.ImageField(required=False, allow_null=True)
    signature_data = serializers.CharField(required=False, allow_blank=True, allow_null=True)

    def validate(self, attrs):
        return self._image(attrs, "signature", "signature_data", "signature.png")


class PhotoIn(_ImageMixin, _Base):
    kind = serializers.ChoiceField(choices=JobPhoto.Kind.values, default=JobPhoto.Kind.OTHER)
    image = serializers.ImageField(required=False, allow_null=True)
    image_data = serializers.CharField(required=False, allow_blank=True, allow_null=True)

    def validate(self, attrs):
        attrs = self._image(attrs, "image", "image_data", "photo.jpg")
        if attrs["image"] is None:
            raise serializers.ValidationError("Attach a photo.")
        return attrs


def _execution(booking):
    execution = JobExecution.objects.filter(booking=booking).first()
    if execution is None:
        raise BusinessError("Start the job first.", code="not_started")
    return execution


def _do_start(ctx, d):
    services.start_job(ctx.booking, ctx.operator, meter_start=d["meter_start"], at=d.get("at"))


def _do_pause(ctx, d):
    services.pause_job(_execution(ctx.booking), reason=d["reason"], at=d.get("at"))


def _do_resume(ctx, d):
    services.resume_job(_execution(ctx.booking), at=d.get("at"))


def _do_downtime(ctx, d):
    services.add_downtime(_execution(ctx.booking), minutes=d["minutes"], reason=d["reason"], at=d.get("at"))


def _do_fuel(ctx, d):
    from equipment.models import Equipment

    equipment = Equipment.objects.filter(pk=d["equipment"]).first() if d.get("equipment") else services.main_equipment(ctx.booking)
    if equipment is None:
        raise BusinessError("This job has no machine to log fuel against.", code="validation_error", status_code=400)
    services.record_fuel(
        equipment=equipment, litres=d["litres"], meter_reading=d.get("meter_reading"), booking=ctx.booking,
        operator=ctx.operator, filled_at=d.get("at"), receipt_photo=d.get("receipt_photo"),
        receipt_reference=d["receipt_reference"], notes=d["notes"],
    )


def _do_breakdown(ctx, d):
    execution = JobExecution.objects.filter(booking=ctx.booking).first()
    services.report_breakdown_for_job(
        ctx.booking, user=ctx.user, execution=execution, description=d["description"], severity=d["severity"],
        lat=d.get("lat"), lon=d.get("lon"), photo=d.get("photo"), at=d.get("at"),
    )


def _do_complete(ctx, d):
    services.complete_work(
        _execution(ctx.booking), meter_end=d["meter_end"], actual_acres=d.get("actual_acres"), notes=d["notes"],
        downtime_minutes=d["downtime_minutes"], downtime_reason=d["downtime_reason"], at=d.get("at"),
    )


def _do_confirm(ctx, d):
    services.confirm_farmer(_execution(ctx.booking), name=d["name"], signature=d.get("signature"), at=d.get("at"))


def _do_photo(ctx, d):
    services.add_photo(_execution(ctx.booking), image=d["image"], kind=d["kind"], at=d.get("at"))


OPERATIONS = {
    "start": (StartIn, _do_start),
    "pause": (ReasonIn, _do_pause),
    "resume": (ResumeIn, _do_resume),
    "downtime": (DowntimeIn, _do_downtime),
    "fuel": (FuelIn, _do_fuel),
    "breakdown": (BreakdownIn, _do_breakdown),
    "complete": (CompleteIn, _do_complete),
    "confirm": (ConfirmIn, _do_confirm),
    "photo": (PhotoIn, _do_photo),
}
# Operations that must not be applied on top of a job the office has already closed or verified.
STATE_CHANGING = {"start", "pause", "resume", "downtime", "complete"}


class Context:
    def __init__(self, user, operator, booking):
        self.user, self.operator, self.booking = user, operator, booking


def apply_operation(op_type, ctx, payload):
    """Validate `payload` with the operation's serializer and run it. Raises DRF ValidationError / BusinessError."""
    if op_type not in OPERATIONS:
        raise BusinessError(f"Unknown operation '{op_type}'.", code="unknown_operation", status_code=400)
    serializer_class, handler = OPERATIONS[op_type]
    serializer = serializer_class(data=payload)
    serializer.is_valid(raise_exception=True)
    handler(ctx, serializer.validated_data)


def detect_conflict(op_type, booking):
    """Why an offline operation can no longer be applied cleanly (None = fine). Conflicts are kept for a manager."""
    from bookings.models import Booking

    execution = JobExecution.objects.filter(booking=booking).first()
    if booking.status == Booking.Status.CANCELLED:
        return ("job_cancelled", "This job was cancelled by the office after you went offline.")
    if op_type in STATE_CHANGING:
        if execution and execution.status == JobExecution.Status.VERIFIED:
            return ("job_verified", "The office already verified this job; your offline entry was kept for review and not applied.")
        if booking.status == Booking.Status.COMPLETED and (execution is None or op_type != "complete"):
            return ("job_completed_by_office", "The office already completed this job; your offline entry was kept for review and not applied.")
    return None


def now():
    return timezone.now()
