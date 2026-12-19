"""Fleet health: work orders, spare parts, breakdown incidents and stored recovery proposals."""
from django.conf import settings
from django.db import models
from django.db.models import F, Q


class SparePart(models.Model):
    name = models.CharField(max_length=120)
    sku = models.CharField(max_length=40, unique=True)
    compatible_equipment = models.ManyToManyField("equipment.Equipment", blank=True, related_name="spare_parts")
    stock = models.PositiveIntegerField(default=0)
    min_stock = models.PositiveIntegerField(default=0)
    unit_cost = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    supplier = models.CharField(max_length=120, blank=True)

    class Meta:
        ordering = ["name"]
        constraints = [
            # The database refuses negative stock even if some code path forgets to check.
            models.CheckConstraint(condition=Q(stock__gte=0), name="sparepart_stock_nonnegative"),
            models.CheckConstraint(condition=Q(unit_cost__gte=0), name="sparepart_cost_nonnegative"),
        ]

    @property
    def is_low(self):
        return self.stock <= self.min_stock

    def __str__(self):
        return f"{self.sku} {self.name}"


class MaintenanceOrder(models.Model):
    class Kind(models.TextChoices):
        PREVENTIVE = "preventive", "Preventive service"
        BREAKDOWN = "breakdown", "Breakdown repair"
        INSPECTION = "inspection", "Inspection"

    class Priority(models.TextChoices):
        LOW = "low", "Low"
        NORMAL = "normal", "Normal"
        HIGH = "high", "High"
        URGENT = "urgent", "Urgent"

    class Status(models.TextChoices):
        OPEN = "open", "Open"
        AWAITING_PARTS = "awaiting_parts", "Awaiting parts"
        IN_REPAIR = "in_repair", "In repair"
        COMPLETED = "completed", "Completed"
        CANCELLED = "cancelled", "Cancelled"

    equipment = models.ForeignKey("equipment.Equipment", on_delete=models.PROTECT, related_name="work_orders")
    issue = models.TextField()
    kind = models.CharField(max_length=12, choices=Kind.choices, default=Kind.PREVENTIVE)
    assigned_mechanic = models.CharField(max_length=100, blank=True)
    assigned_user = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    priority = models.CharField(max_length=8, choices=Priority.choices, default=Priority.NORMAL)
    estimated_cost = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    actual_cost = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    status = models.CharField(max_length=15, choices=Status.choices, default=Status.OPEN)
    opened_at = models.DateTimeField(auto_now_add=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    resolution_notes = models.TextField(blank=True)
    parts_consumed_at = models.DateTimeField(null=True, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        ordering = ["-opened_at"]
        indexes = [models.Index(fields=["status", "kind"]), models.Index(fields=["equipment", "status"])]
        constraints = [
            models.CheckConstraint(condition=Q(estimated_cost__gte=0), name="workorder_estimate_nonneg"),
            models.CheckConstraint(condition=Q(actual_cost__isnull=True) | Q(actual_cost__gte=0), name="workorder_actual_nonneg"),
        ]

    ACTIVE = ("open", "awaiting_parts", "in_repair")

    @property
    def reference(self):
        return f"WO-{self.pk:05d}"

    def __str__(self):
        return f"{self.reference} {self.equipment.code}"


class MaintenanceOrderPart(models.Model):
    order = models.ForeignKey(MaintenanceOrder, on_delete=models.CASCADE, related_name="parts")
    part = models.ForeignKey(SparePart, on_delete=models.PROTECT, related_name="order_lines")
    quantity = models.PositiveIntegerField()

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(quantity__gt=0), name="orderpart_qty_positive"),
            models.UniqueConstraint(fields=["order", "part"], name="orderpart_unique_part"),
        ]


class StockMovement(models.Model):
    class Kind(models.TextChoices):
        IN = "in", "Stock in"
        CONSUME = "consume", "Used in repair"
        ADJUST = "adjust", "Adjustment"

    part = models.ForeignKey(SparePart, on_delete=models.PROTECT, related_name="movements")
    quantity = models.IntegerField(help_text="Signed: positive adds stock, negative removes it")
    kind = models.CharField(max_length=8, choices=Kind.choices)
    work_order = models.ForeignKey(MaintenanceOrder, null=True, blank=True, on_delete=models.SET_NULL, related_name="stock_movements")
    note = models.CharField(max_length=200, blank=True)
    by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    timestamp = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-timestamp", "-id"]
        indexes = [models.Index(fields=["part", "-timestamp"])]
        constraints = [
            models.CheckConstraint(condition=~Q(quantity=0), name="stockmovement_nonzero"),
            models.CheckConstraint(
                condition=(Q(kind="in", quantity__gt=0)) | (Q(kind="consume", quantity__lt=0)) | Q(kind="adjust"),
                name="stockmovement_sign_matches_kind"),
        ]


class BreakdownIncident(models.Model):
    class Severity(models.TextChoices):
        MINOR = "minor", "Minor"
        MAJOR = "major", "Major"
        CRITICAL = "critical", "Critical"

    class Status(models.TextChoices):
        REPORTED = "reported", "Reported"
        DIAGNOSING = "diagnosing", "Diagnosing"
        AWAITING_PARTS = "awaiting_parts", "Awaiting parts"
        REPAIRING = "repairing", "Repairing"
        RESOLVED = "resolved", "Resolved"

    equipment = models.ForeignKey("equipment.Equipment", on_delete=models.PROTECT, related_name="incidents")
    booking = models.ForeignKey("bookings.Booking", null=True, blank=True, on_delete=models.SET_NULL, related_name="breakdowns")
    reported_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    reported_at = models.DateTimeField(auto_now_add=True)
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    location_text = models.CharField(max_length=200, blank=True)
    description = models.TextField()
    severity = models.CharField(max_length=10, choices=Severity.choices, default=Severity.MAJOR)
    photo = models.ImageField(upload_to="breakdowns/%Y/%m/", null=True, blank=True)
    status = models.CharField(max_length=15, choices=Status.choices, default=Status.REPORTED)
    mechanic_notes = models.TextField(blank=True)
    resolved_at = models.DateTimeField(null=True, blank=True)
    order = models.OneToOneField(MaintenanceOrder, null=True, blank=True, on_delete=models.SET_NULL, related_name="incident")

    class Meta:
        ordering = ["-reported_at"]
        indexes = [models.Index(fields=["status", "-reported_at"])]
        constraints = [
            models.CheckConstraint(condition=Q(latitude__isnull=True) | (Q(latitude__gte=-90) & Q(latitude__lte=90)), name="incident_lat_range"),
            models.CheckConstraint(condition=Q(longitude__isnull=True) | (Q(longitude__gte=-180) & Q(longitude__lte=180)), name="incident_lon_range"),
            # At most one unresolved incident per machine (makes repeated/offline reports idempotent).
            models.UniqueConstraint(fields=["equipment"], condition=~Q(status="resolved"), name="one_open_incident_per_machine"),
        ]

    @property
    def reference(self):
        return f"BRK-{self.pk:05d}"

    @property
    def is_open(self):
        return self.status != self.Status.RESOLVED


class RecoveryProposal(models.Model):
    """A stored plan for rescuing the bookings hit by a breakdown. Never touches live reservations until approved."""

    class Status(models.TextChoices):
        PROPOSED = "proposed", "Proposed"
        APPROVED = "approved", "Approved"
        PARTIAL = "partially_applied", "Partly applied"
        REJECTED = "rejected", "Rejected"
        SUPERSEDED = "superseded", "Superseded"

    incident = models.ForeignKey(BreakdownIncident, on_delete=models.CASCADE, related_name="proposals")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PROPOSED)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    approved_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    approved_at = models.DateTimeField(null=True, blank=True)
    summary = models.JSONField(default=dict)
    overrides = models.JSONField(default=dict, blank=True, help_text="Manager-entered completed quantities by booking id")
    apply_report = models.JSONField(default=dict, blank=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["incident", "-created_at"])]


class RecoveryItem(models.Model):
    class Outcome(models.TextChoices):
        RECOVERABLE = "recoverable", "Recoverable"
        UNRESOLVED = "unresolved", "Unresolved"

    class Apply(models.TextChoices):
        PENDING = "pending", "Pending"
        APPLIED = "applied", "Applied"
        FAILED = "failed", "Failed revalidation"
        SKIPPED = "skipped", "Not applied"

    proposal = models.ForeignKey(RecoveryProposal, on_delete=models.CASCADE, related_name="items")
    booking = models.ForeignKey("bookings.Booking", on_delete=models.PROTECT, related_name="recovery_items")
    phase = models.CharField(max_length=10, choices=[("active", "In progress"), ("upcoming", "Upcoming")])
    outcome = models.CharField(max_length=12, choices=Outcome.choices)
    strategy = models.CharField(max_length=20, blank=True)  # substitute | reschedule | continuation | none
    original = models.JSONField(default=dict)
    replacement = models.JSONField(null=True, blank=True)
    delay_minutes = models.IntegerField(null=True, blank=True)
    done_quantity = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    remaining_quantity = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True)
    done_source = models.CharField(max_length=120, blank=True)
    reasons = models.JSONField(default=list)
    draft_message = models.TextField(blank=True)
    apply_status = models.CharField(max_length=10, choices=Apply.choices, default=Apply.PENDING)
    apply_message = models.CharField(max_length=300, blank=True)
    continuation_booking = models.ForeignKey("bookings.Booking", null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        ordering = ["id"]
        constraints = [models.UniqueConstraint(fields=["proposal", "booking"], name="recoveryitem_unique_booking")]
