import uuid

from django.contrib.postgres.fields import ArrayField
from django.db import models

from equipment.models import Category


class Service(models.Model):
    """A rentable service. Prices live here (editable in admin / Settings page), never hardcoded in code."""

    class Unit(models.TextChoices):
        HOUR = "hour", "Per hour"
        ACRE = "acre", "Per acre"
        DAY = "day", "Per day"

    code = models.SlugField(max_length=30, unique=True)
    name = models.CharField(max_length=80)
    description = models.CharField(max_length=250, blank=True)
    billing_unit = models.CharField(max_length=10, choices=Unit.choices)
    unit_price = models.DecimalField(max_digits=10, decimal_places=2)
    # Every category listed here must be reserved together (e.g. seed drilling = tractor + seed drill).
    required_categories = ArrayField(models.CharField(max_length=30, choices=Category.choices), default=list)
    # Skill an operator needs. Blank = no operator needed (small tools).
    operator_skill = models.CharField(max_length=30, choices=Category.choices, blank=True)
    # Work-rate rule: for acre-billed services, duration = acres / acres_per_hour.
    acres_per_hour = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True)
    is_active = models.BooleanField(default=True)

    class Meta:
        ordering = ["name"]
        constraints = [models.CheckConstraint(condition=models.Q(unit_price__gt=0), name="service_price_positive")]

    def __str__(self):
        return f"{self.name} (₹{self.unit_price}/{self.billing_unit})"


def _placeholder_reference():
    return f"TMP-{uuid.uuid4().hex[:12]}"


class Booking(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Pending"
        SCHEDULED = "scheduled", "Scheduled"
        IN_PROGRESS = "in_progress", "In progress"
        COMPLETED = "completed", "Completed"
        CANCELLED = "cancelled", "Cancelled"

    reference = models.CharField(max_length=20, unique=True, default=_placeholder_reference)
    farmer = models.ForeignKey("farmers.Farmer", on_delete=models.PROTECT, related_name="bookings")
    service = models.ForeignKey(Service, on_delete=models.PROTECT, related_name="bookings")
    # The field this job is on (optional: older bookings have none). Gives location for travel time and weather.
    field = models.ForeignKey("crm.FarmField", null=True, blank=True, on_delete=models.SET_NULL, related_name="bookings")
    # Configurable agricultural urgency: 0 normal, 1 high, 2 critical. Never overrides hard constraints.
    urgency = models.PositiveSmallIntegerField(default=0)
    urgency_reason = models.CharField(max_length=200, blank=True)
    requested_date = models.DateField()
    preferred_time = models.TimeField(null=True, blank=True)
    needed_by = models.DateField(null=True, blank=True, help_text="Hard deadline: the scheduler will not go past it")
    quantity = models.DecimalField(max_digits=8, decimal_places=2, help_text="Hours, acres or days (see service unit)")
    estimated_duration_hours = models.DecimalField(max_digits=6, decimal_places=2)
    # Rate is copied from the service when booked so later price edits never change old bookings/invoices.
    agreed_rate = models.DecimalField(max_digits=10, decimal_places=2)
    estimated_amount = models.DecimalField(max_digits=12, decimal_places=2)
    notes = models.TextField(blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    created_at = models.DateTimeField(auto_now_add=True)

    # Filled in when scheduled (convenience copy of the reservation window)
    scheduled_start = models.DateTimeField(null=True, blank=True)
    scheduled_end = models.DateTimeField(null=True, blank=True)

    # Filled in on start / completion
    started_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    actual_quantity = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    actual_start = models.DateTimeField(null=True, blank=True)
    actual_end = models.DateTimeField(null=True, blank=True)
    meter_start = models.DecimalField(max_digits=8, decimal_places=1, null=True, blank=True)
    meter_end = models.DecimalField(max_digits=8, decimal_places=1, null=True, blank=True)
    completion_notes = models.TextField(blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["status", "requested_date"]), models.Index(fields=["created_at"])]
        constraints = [models.CheckConstraint(condition=models.Q(quantity__gt=0), name="booking_quantity_positive")]

    def __str__(self):
        return f"{self.reference} - {self.farmer} - {self.service.name}"


class FollowUp(models.Model):
    """
    A recommended straw-reaper booking after a combine-harvester job is completed (residue management).
    One per source booking. Confirming it creates a real booking (created_booking); dismissing keeps the note.
    """

    class Status(models.TextChoices):
        RECOMMENDED = "recommended", "Recommended"
        CONFIRMED = "confirmed", "Confirmed"
        DISMISSED = "dismissed", "Dismissed"

    source_booking = models.OneToOneField(Booking, on_delete=models.CASCADE, related_name="followup")
    target_service = models.ForeignKey(Service, on_delete=models.PROTECT, related_name="followups")
    recommended_quantity = models.DecimalField(max_digits=8, decimal_places=2, help_text="Acres = the harvested acres")
    recommended_date = models.DateField()
    status = models.CharField(max_length=15, choices=Status.choices, default=Status.RECOMMENDED)
    created_booking = models.OneToOneField(Booking, null=True, blank=True, on_delete=models.SET_NULL, related_name="followup_origin")
    created_at = models.DateTimeField(auto_now_add=True)
    decided_by = models.ForeignKey("accounts.User", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    decided_at = models.DateTimeField(null=True, blank=True)
    note = models.CharField(max_length=250, blank=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.CheckConstraint(
                condition=~models.Q(status="confirmed") | models.Q(created_booking__isnull=False),
                name="followup_confirmed_needs_booking"),
            models.CheckConstraint(condition=models.Q(recommended_quantity__gt=0), name="followup_quantity_positive"),
        ]

    def __str__(self):
        return f"Follow-up for {self.source_booking_id} ({self.status})"
