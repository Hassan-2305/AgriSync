from decimal import Decimal

from django.conf import settings
from django.core.validators import FileExtensionValidator
from django.db import models
from django.db.models import Q

OPEN_STATUSES = ("open", "unreachable")  # the tool is still out


class ToolPolicy(models.Model):
    """Single editable row (pk=1) holding the tool-rental policy. Edit in Django admin; nothing is hardcoded in logic."""

    deposit_amount = models.DecimalField(max_digits=10, decimal_places=2, default=Decimal("1000.00"),
                                         help_text="Default security deposit per checkout")
    late_rate_multiplier = models.DecimalField(max_digits=4, decimal_places=2, default=Decimal("1.00"),
                                               help_text="Late day rate = daily rate x this")
    min_billable_days = models.PositiveSmallIntegerField(default=1)
    grace_hours = models.PositiveSmallIntegerField(default=0, help_text="Hours after the due moment before a tool counts as late")
    default_daily_rate_service = models.SlugField(default="small-tools", help_text="Service code whose unit price is the default daily rate")
    unreachable_review_days = models.PositiveSmallIntegerField(default=5, help_text="Suggest a write-off review after this many days overdue")
    max_photo_mb = models.PositiveSmallIntegerField(default=5)

    class Meta:
        verbose_name_plural = "tool policy"

    def save(self, *args, **kwargs):
        self.pk = 1
        super().save(*args, **kwargs)

    @classmethod
    def get(cls):
        return cls.objects.get_or_create(pk=1)[0]

    def __str__(self):
        return "Tool rental policy"


class ToolUnit(models.Model):
    """One individually identifiable tool (SPR-07, PMP-03). `overdue` is derived at read time, never stored."""

    class Kind(models.TextChoices):
        SPRAYER = "sprayer", "Battery sprayer"
        PUMP = "pump", "Water pump"
        OTHER = "other", "Other tool"

    class Status(models.TextChoices):
        AVAILABLE = "available", "Available"
        RESERVED = "reserved", "Reserved"
        CHECKED_OUT = "checked_out", "Checked out"
        DAMAGED = "damaged", "Damaged"
        UNDER_REPAIR = "under_repair", "Under repair"
        LOST = "lost", "Lost / written off"

    code = models.CharField(max_length=20, unique=True)
    kind = models.CharField(max_length=20, choices=Kind.choices, default=Kind.OTHER)
    name = models.CharField(max_length=80)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.AVAILABLE)
    condition_notes = models.TextField(blank=True)
    daily_rate = models.DecimalField(max_digits=8, decimal_places=2, null=True, blank=True,
                                     help_text="Blank = use the 'small-tools' service price")
    replacement_value = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True,
                                            help_text="Caps damage charges and tool-loss charges")
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["code"]
        indexes = [models.Index(fields=["status"]), models.Index(fields=["kind"])]
        constraints = [
            models.CheckConstraint(condition=Q(daily_rate__isnull=True) | Q(daily_rate__gt=0), name="toolunit_rate_positive"),
        ]

    def __str__(self):
        return f"{self.code} {self.name}"


def _photo_path(instance, filename):
    return f"toolrental/{instance.rental_id}/{instance.stage}/{filename}"


class ToolRental(models.Model):
    class Status(models.TextChoices):
        OPEN = "open", "Out with farmer"
        RETURNED = "returned", "Returned, to settle"
        SETTLED = "settled", "Settled"
        WRITTEN_OFF = "written_off", "Written off"
        UNREACHABLE = "unreachable", "Unreachable"

    class Condition(models.TextChoices):
        GOOD = "good", "Good"
        FAIR = "fair", "Fair / worn"
        DAMAGED = "damaged", "Damaged"

    tool = models.ForeignKey(ToolUnit, on_delete=models.PROTECT, related_name="rentals")
    farmer = models.ForeignKey("farmers.Farmer", on_delete=models.PROTECT, related_name="tool_rentals")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.OPEN)

    checkout_at = models.DateTimeField()
    expected_return_date = models.DateField()
    daily_rate = models.DecimalField(max_digits=8, decimal_places=2, help_text="Snapshot at checkout")
    deposit_amount = models.DecimalField(max_digits=10, decimal_places=2)
    deposit_collected = models.BooleanField(default=False)
    deposit_method = models.CharField(max_length=10, blank=True)
    initial_condition = models.CharField(max_length=10, choices=Condition.choices, default=Condition.GOOD)
    initial_notes = models.TextField(blank=True)

    actual_return_at = models.DateTimeField(null=True, blank=True)
    return_condition = models.CharField(max_length=10, choices=Condition.choices, blank=True)
    return_notes = models.TextField(blank=True)
    damage_description = models.TextField(blank=True)
    damage_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    damage_authorised_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    settled_at = models.DateTimeField(null=True, blank=True)
    settlement = models.JSONField(null=True, blank=True, help_text="Frozen settlement result (idempotent re-reads)")
    balance_due = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    unreachable_note = models.TextField(blank=True)

    handled_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-checkout_at"]
        indexes = [models.Index(fields=["status"]), models.Index(fields=["farmer", "status"]), models.Index(fields=["tool", "status"])]
        constraints = [
            # One tool, one open rental: the database is the last line of defence against double checkout.
            models.UniqueConstraint(fields=["tool"], condition=Q(status__in=OPEN_STATUSES), name="toolrental_one_open_per_tool"),
            models.CheckConstraint(condition=Q(daily_rate__gt=0), name="toolrental_rate_positive"),
            models.CheckConstraint(condition=Q(deposit_amount__gte=0) & Q(damage_amount__gte=0) & Q(balance_due__gte=0),
                                   name="toolrental_amounts_non_negative"),
        ]

    @property
    def is_open(self):
        return self.status in OPEN_STATUSES

    def __str__(self):
        return f"{self.tool.code} -> {self.farmer_id} ({self.status})"


class ToolRentalPhoto(models.Model):
    class Stage(models.TextChoices):
        CHECKOUT = "checkout", "Checkout"
        RETURN = "return", "Return"
        DAMAGE = "damage", "Damage"

    rental = models.ForeignKey(ToolRental, on_delete=models.CASCADE, related_name="photos")
    stage = models.CharField(max_length=10, choices=Stage.choices)
    image = models.ImageField(upload_to=_photo_path, validators=[FileExtensionValidator(["jpg", "jpeg", "png", "webp"])])
    caption = models.CharField(max_length=120, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at"]


class DepositLedger(models.Model):
    """Every rupee movement of a tool rental. Deposits sit here as a LIABILITY until applied; only
    rental_charge_applied + late_charge_applied are recognised as revenue."""

    class Type(models.TextChoices):
        DEPOSIT_IN = "deposit_in", "Deposit received"
        RENTAL_CHARGE = "rental_charge_applied", "Rental charge applied"
        LATE_CHARGE = "late_charge_applied", "Late charge applied"
        DAMAGE = "damage_deduction", "Damage deduction"
        REFUND = "refund", "Deposit refund"
        FORFEIT = "deposit_forfeit", "Deposit retained (write-off)"
        BALANCE_DUE = "balance_due", "Balance due from farmer"
        BALANCE_PAYMENT = "balance_payment", "Balance payment"

    rental = models.ForeignKey(ToolRental, on_delete=models.PROTECT, related_name="ledger")
    farmer = models.ForeignKey("farmers.Farmer", on_delete=models.PROTECT, related_name="+")
    entry_type = models.CharField(max_length=30, choices=Type.choices)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    method = models.CharField(max_length=10, blank=True)
    reference = models.CharField(max_length=60, blank=True)
    note = models.CharField(max_length=200, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]
        indexes = [models.Index(fields=["farmer", "created_at"]), models.Index(fields=["entry_type"])]
        constraints = [models.CheckConstraint(condition=Q(amount__gt=0), name="depositledger_amount_positive")]
