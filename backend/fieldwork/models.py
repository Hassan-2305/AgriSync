"""
Field execution records: what actually happened on the job (meter, time, area, photos, farmer sign-off) and
the diesel log. The invoice follows the AUTHORISED quantity derived from these records, never a typed-in number.
"""
import uuid
from decimal import Decimal

from django.conf import settings
from django.db import models
from django.db.models import F, Q


def _upload(prefix, filename):
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else "jpg"
    return f"fieldwork/{prefix}/{uuid.uuid4().hex}.{ext[:4]}"


def job_photo_path(instance, filename):
    return _upload("photos", filename)


def signature_path(instance, filename):
    return _upload("signatures", filename)


def receipt_path(instance, filename):
    return _upload("receipts", filename)


class JobExecution(models.Model):
    class Status(models.TextChoices):
        RUNNING = "running", "Running"
        PAUSED = "paused", "Paused"
        COMPLETED = "completed", "Completed (awaiting sign-off)"
        VERIFIED = "verified", "Verified by manager"
        DISPUTED = "disputed", "Needs manager review"

    booking = models.OneToOneField("bookings.Booking", on_delete=models.CASCADE, related_name="execution")
    operator = models.ForeignKey("equipment.Operator", null=True, blank=True, on_delete=models.SET_NULL, related_name="executions")
    equipment = models.ForeignKey("equipment.Equipment", null=True, blank=True, on_delete=models.SET_NULL, related_name="executions")
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.RUNNING)

    start_at = models.DateTimeField()
    end_at = models.DateTimeField(null=True, blank=True)
    meter_start = models.DecimalField(max_digits=8, decimal_places=1, null=True, blank=True)
    meter_end = models.DecimalField(max_digits=8, decimal_places=1, null=True, blank=True)
    actual_acres = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)

    # Four different notions of time (see services.recompute): elapsed, engine (meter), productive, authorised billable.
    engine_hours = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal("0"))
    productive_hours = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal("0"))
    downtime_hours = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal("0"))
    billable_hours = models.DecimalField(max_digits=8, decimal_places=2, default=Decimal("0"))
    # Manager-authorised working hours / acres. NULL until a manager verifies the job.
    approved_hours = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    approved_acres = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)

    downtime_reason = models.CharField(max_length=200, blank=True)
    notes = models.TextField(blank=True)

    # Recorded vs declared area (neutral comparison, a manager decides).
    reference_acres = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    area_difference_pct = models.DecimalField(max_digits=7, decimal_places=1, null=True, blank=True)
    needs_review = models.BooleanField(default=False)
    review_reason = models.CharField(max_length=250, blank=True)

    # Farmer confirmation on the operator's phone.
    farmer_confirmed = models.BooleanField(default=False)
    confirmed_by_name = models.CharField(max_length=120, blank=True)
    confirmed_at = models.DateTimeField(null=True, blank=True)
    signature_data = models.ImageField(upload_to=signature_path, null=True, blank=True)

    verified_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    verified_at = models.DateTimeField(null=True, blank=True)
    verification_note = models.CharField(max_length=300, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-start_at"]
        indexes = [models.Index(fields=["status"]), models.Index(fields=["operator", "status"])]
        constraints = [
            models.CheckConstraint(
                condition=Q(meter_start__isnull=True) | Q(meter_end__isnull=True) | Q(meter_end__gte=F("meter_start")),
                name="execution_meter_not_backwards",
            ),
            models.CheckConstraint(condition=Q(actual_acres__isnull=True) | Q(actual_acres__gt=0), name="execution_acres_positive"),
            models.CheckConstraint(condition=Q(approved_hours__isnull=True) | Q(approved_hours__gte=0), name="execution_approved_hours_ok"),
            models.CheckConstraint(condition=Q(end_at__isnull=True) | Q(end_at__gt=F("start_at")), name="execution_end_after_start"),
        ]

    def __str__(self):
        return f"Execution of {self.booking.reference} ({self.status})"


class JobDowntime(models.Model):
    """A stretch of non-working time (paused, stuck, breakdown...). Non-billable unless a manager authorises it."""

    execution = models.ForeignKey(JobExecution, on_delete=models.CASCADE, related_name="downtimes")
    started_at = models.DateTimeField(null=True, blank=True)
    ended_at = models.DateTimeField(null=True, blank=True)
    minutes = models.PositiveIntegerField(default=0)
    reason = models.CharField(max_length=200, blank=True)
    billable = models.BooleanField(default=False)
    authorised_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    authorised_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["id"]

    @property
    def is_open(self):
        return self.started_at is not None and self.ended_at is None


class JobPhoto(models.Model):
    class Kind(models.TextChoices):
        FIELD_START = "field_start", "Field before work"
        FIELD_END = "field_end", "Finished field"
        OTHER = "other", "Other"

    execution = models.ForeignKey(JobExecution, on_delete=models.CASCADE, related_name="photos")
    image = models.ImageField(upload_to=job_photo_path)
    kind = models.CharField(max_length=12, choices=Kind.choices, default=Kind.OTHER)
    taken_at = models.DateTimeField()
    uploaded_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["taken_at", "id"]


class FuelLog(models.Model):
    equipment = models.ForeignKey("equipment.Equipment", on_delete=models.PROTECT, related_name="fuel_logs")
    booking = models.ForeignKey("bookings.Booking", null=True, blank=True, on_delete=models.SET_NULL, related_name="fuel_logs")
    operator = models.ForeignKey("equipment.Operator", null=True, blank=True, on_delete=models.SET_NULL, related_name="fuel_logs")
    filled_at = models.DateTimeField()
    litres = models.DecimalField(max_digits=7, decimal_places=2)
    cost_per_litre = models.DecimalField(max_digits=7, decimal_places=2)
    total_cost = models.DecimalField(max_digits=10, decimal_places=2)
    meter_reading = models.DecimalField(max_digits=8, decimal_places=1, null=True, blank=True)
    receipt_photo = models.ImageField(upload_to=receipt_path, null=True, blank=True)
    receipt_reference = models.CharField(max_length=60, blank=True)
    notes = models.CharField(max_length=250, blank=True)
    # A manager can clear an automatic 'for review' flag after looking into it.
    review_status = models.CharField(max_length=10, blank=True, choices=[("cleared", "Looked into - fine"), ("followup", "Follow-up needed")])
    review_note = models.CharField(max_length=250, blank=True)
    reviewed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    reviewed_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-filled_at", "-id"]
        indexes = [models.Index(fields=["equipment", "filled_at"]), models.Index(fields=["booking"])]
        constraints = [
            models.CheckConstraint(condition=Q(litres__gt=0), name="fuel_litres_positive"),
            models.CheckConstraint(condition=Q(cost_per_litre__gt=0), name="fuel_price_positive"),
            models.CheckConstraint(condition=Q(total_cost__gt=0), name="fuel_total_positive"),
        ]


class SyncOperation(models.Model):
    """One queued field action received from a phone. Unique op_id = replays never apply twice."""

    class Status(models.TextChoices):
        APPLIED = "applied", "Applied"
        CONFLICT = "conflict", "Conflict - needs review"
        REJECTED = "rejected", "Rejected"

    op_id = models.UUIDField(unique=True)
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="+")
    type = models.CharField(max_length=20)
    booking = models.ForeignKey("bookings.Booking", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    client_timestamp = models.DateTimeField(null=True, blank=True)
    status = models.CharField(max_length=10, choices=Status.choices)
    code = models.CharField(max_length=40, blank=True)
    message = models.CharField(max_length=300, blank=True)
    result = models.JSONField(default=dict, blank=True)
    received_at = models.DateTimeField(auto_now_add=True)
    resolved = models.BooleanField(default=False, help_text="A manager has looked at this conflict")

    class Meta:
        ordering = ["-received_at"]
        indexes = [models.Index(fields=["status", "resolved"])]
