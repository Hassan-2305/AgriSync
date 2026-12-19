from decimal import Decimal

from django.conf import settings
from django.db import models
from django.db.models import F, Q

ZERO = Decimal("0")


class Invoice(models.Model):
    class Status(models.TextChoices):
        UNPAID = "unpaid", "Unpaid"
        PARTIAL = "partial", "Partially paid"
        PAID = "paid", "Paid"

    reference = models.CharField(max_length=20, unique=True)
    # OneToOne = the database itself refuses a second invoice for the same booking.
    booking = models.OneToOneField("bookings.Booking", on_delete=models.PROTECT, related_name="invoice")
    farmer = models.ForeignKey("farmers.Farmer", on_delete=models.PROTECT, related_name="invoices")
    # Amount payable now. total = base + extra - discount + tax - credited (enforced by a DB constraint).
    total_amount = models.DecimalField(max_digits=12, decimal_places=2)
    amount_paid = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.UNPAID)
    created_at = models.DateTimeField(auto_now_add=True)

    # --- V2: how total_amount is built ------------------------------------------------------------
    base_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0, help_text="Confirmed quantity x agreed rate")
    extra_charges = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    discount_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    tax_rate = models.DecimalField(max_digits=5, decimal_places=2, default=0, help_text="Percent. 0 = no GST (default for farm machine hire)")
    tax_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    credited_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0, help_text="Sum of credit notes")
    tax_note = models.CharField(max_length=200, blank=True)
    # --- payment terms
    due_date = models.DateField(null=True, blank=True, db_index=True)
    deferred_until_harvest = models.BooleanField(default=False)
    expected_payment_date = models.DateField(null=True, blank=True, help_text="Farmer's promised date (e.g. after the crop is sold)")

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["status"]), models.Index(fields=["created_at"])]
        constraints = [
            models.CheckConstraint(condition=Q(total_amount__gte=0), name="invoice_total_non_negative"),
            models.CheckConstraint(condition=Q(amount_paid__gte=0) & Q(amount_paid__lte=F("total_amount")), name="invoice_paid_within_total"),
            models.CheckConstraint(
                condition=Q(base_amount__gte=0) & Q(extra_charges__gte=0) & Q(discount_amount__gte=0)
                & Q(tax_amount__gte=0) & Q(credited_amount__gte=0),
                name="invoice_components_non_negative",
            ),
            models.CheckConstraint(
                condition=Q(total_amount=F("base_amount") + F("extra_charges") - F("discount_amount") + F("tax_amount") - F("credited_amount")),
                name="invoice_total_matches_components",
            ),
        ]

    @property
    def outstanding(self):
        return self.total_amount - self.amount_paid

    def __str__(self):
        return f"{self.reference} Rs {self.total_amount}"


class Payment(models.Model):
    class Method(models.TextChoices):
        CASH = "cash", "Cash"
        UPI = "upi", "UPI (recorded)"

    invoice = models.ForeignKey(Invoice, on_delete=models.PROTECT, related_name="payments")
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    method = models.CharField(max_length=10, choices=Method.choices)
    paid_at = models.DateTimeField()
    reference = models.CharField(
        max_length=60, blank=True,
        help_text="UPI transaction id (UTR) / receipt number - typed in by staff, not verified by KrishiFlow",
    )
    # Optional client-supplied key: a repeated submission with the same key can never create a second payment.
    idempotency_key = models.CharField(max_length=100, null=True, blank=True, unique=True)
    recorded_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        ordering = ["-paid_at"]
        constraints = [models.CheckConstraint(condition=Q(amount__gt=0), name="payment_amount_positive")]

    def __str__(self):
        return f"Rs {self.amount} {self.method} for {self.invoice.reference}"


class ImmutableModel(models.Model):
    """Rows that are written once: corrections are made by adding new rows, never by editing history."""

    class Meta:
        abstract = True

    def save(self, *args, **kwargs):
        if self.pk and not self._state.adding:
            raise ValueError(f"{self.__class__.__name__} rows are immutable; add a new row instead.")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise ValueError(f"{self.__class__.__name__} rows cannot be deleted.")


class InvoiceLine(ImmutableModel):
    """An authorised adjustment on an invoice: an extra charge (e.g. extra labour) or a discount."""

    class Kind(models.TextChoices):
        CHARGE = "charge", "Additional charge"
        DISCOUNT = "discount", "Discount"

    invoice = models.ForeignKey(Invoice, on_delete=models.PROTECT, related_name="lines")
    kind = models.CharField(max_length=10, choices=Kind.choices)
    description = models.CharField(max_length=200)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    reason = models.CharField(max_length=300)
    authorised_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]
        constraints = [models.CheckConstraint(condition=Q(amount__gt=0), name="invoiceline_amount_positive")]


class CreditNote(ImmutableModel):
    """An authorised correction that reduces what a farmer owes. Never edits the original invoice amounts."""

    invoice = models.ForeignKey(Invoice, on_delete=models.PROTECT, related_name="credit_notes")
    reference = models.CharField(max_length=20, unique=True)
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    reason = models.CharField(max_length=300)
    authorised_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]
        constraints = [models.CheckConstraint(condition=Q(amount__gt=0), name="creditnote_amount_positive")]

    def __str__(self):
        return f"{self.reference} -Rs {self.amount}"


class FinanceSetting(models.Model):
    """Single-row business settings (edit in admin). Defaults are examples, not legal advice."""

    default_credit_days = models.PositiveSmallIntegerField(default=30, help_text="Invoice due date = invoice date + this many days")
    harvest_deferral_days = models.PositiveSmallIntegerField(default=120, help_text="Used when a farmer pays only after harvest/sale and no date is given")
    overtime_after_hours_per_day = models.DecimalField(max_digits=4, decimal_places=2, default=8)
    overtime_multiplier = models.DecimalField(max_digits=3, decimal_places=2, default=Decimal("1.5"))
    default_tax_rate = models.DecimalField(max_digits=5, decimal_places=2, default=0, help_text="Percent used when a service has no TaxConfig. 0 by default.")
    default_tax_note = models.CharField(
        max_length=200, blank=True,
        default="Agricultural machine hire for farming - no GST applied (default configuration)",
    )

    def __str__(self):
        return "Finance settings"

    @classmethod
    def get(cls):
        return cls.objects.order_by("id").first() or cls.objects.create()


class TaxConfig(models.Model):
    """Optional per-service tax rate. Without a row the FinanceSetting default (0%) applies."""

    service = models.OneToOneField("bookings.Service", on_delete=models.CASCADE, related_name="tax_config")
    rate = models.DecimalField(max_digits=5, decimal_places=2, default=0)
    note = models.CharField(max_length=200, blank=True)

    class Meta:
        constraints = [models.CheckConstraint(condition=Q(rate__gte=0) & Q(rate__lte=100), name="taxconfig_rate_valid")]


class ReminderLog(models.Model):
    """Written ONLY when staff say they sent a reminder themselves (call / WhatsApp). KrishiFlow sends nothing."""

    class Channel(models.TextChoices):
        MANUAL = "manual", "Sent manually by staff"

    farmer = models.ForeignKey("farmers.Farmer", on_delete=models.PROTECT, related_name="reminder_logs")
    channel = models.CharField(max_length=10, choices=Channel.choices, default=Channel.MANUAL)
    language = models.CharField(max_length=2, default="hi")
    text = models.TextField()
    amount_outstanding = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["farmer", "-created_at"])]


# ---------------------------------------------------------------- operator wages
class PayPeriod(models.Model):
    class Status(models.TextChoices):
        OPEN = "open", "Open"
        APPROVED = "approved", "Approved"
        PAID = "paid", "Paid"

    start = models.DateField()
    end = models.DateField()
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.OPEN)
    approved_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-start"]
        constraints = [
            models.CheckConstraint(condition=Q(start__lte=F("end")), name="payperiod_start_before_end"),
            models.UniqueConstraint(fields=["start", "end"], name="payperiod_unique_range"),
        ]

    def __str__(self):
        return f"{self.start} to {self.end}"


class WageEntry(models.Model):
    """One approved work record (operator x job), paid once. The unique constraint makes double payment impossible."""

    class Status(models.TextChoices):
        PENDING = "pending", "Pending approval"
        APPROVED = "approved", "Approved"
        PAID = "paid", "Paid"

    class Source(models.TextChoices):
        EXECUTION = "execution", "Verified field record"
        BOOKING_TIMES = "booking_times", "Job start/end times"

    period = models.ForeignKey(PayPeriod, on_delete=models.PROTECT, related_name="entries")
    operator = models.ForeignKey("equipment.Operator", on_delete=models.PROTECT, related_name="wage_entries")
    booking = models.ForeignKey("bookings.Booking", on_delete=models.PROTECT, related_name="wage_entries")
    work_date = models.DateField()
    approved_hours = models.DecimalField(max_digits=6, decimal_places=2)
    regular_hours = models.DecimalField(max_digits=6, decimal_places=2)
    overtime_hours = models.DecimalField(max_digits=6, decimal_places=2, default=0)
    rate = models.DecimalField(max_digits=7, decimal_places=2, help_text="Operator hourly rate when generated (snapshot)")
    overtime_multiplier = models.DecimalField(max_digits=3, decimal_places=2, default=1)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    source = models.CharField(max_length=15, choices=Source.choices, default=Source.BOOKING_TIMES)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.PENDING)
    paid_at = models.DateTimeField(null=True, blank=True)
    payment_method = models.CharField(max_length=10, blank=True)
    payment_reference = models.CharField(max_length=60, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-work_date", "operator__name"]
        indexes = [models.Index(fields=["period", "status"]), models.Index(fields=["operator", "work_date"])]
        constraints = [
            models.UniqueConstraint(fields=["operator", "booking"], name="wage_unique_operator_booking"),
            models.CheckConstraint(condition=Q(approved_hours__gt=0) & Q(amount__gte=0) & Q(overtime_hours__gte=0), name="wage_values_valid"),
        ]


# ---------------------------------------------------------------- equipment finance & subsidy
class EquipmentAsset(models.Model):
    name = models.CharField(max_length=120)
    equipment = models.ForeignKey("equipment.Equipment", null=True, blank=True, on_delete=models.SET_NULL, related_name="finance_assets")
    purchase_cost = models.DecimalField(max_digits=12, decimal_places=2)
    purchase_date = models.DateField(null=True, blank=True)
    financed_amount = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    lender = models.CharField(max_length=100, blank=True)
    emi_amount = models.DecimalField(max_digits=10, decimal_places=2, default=0)
    first_due_date = models.DateField(null=True, blank=True)
    tenure_months = models.PositiveSmallIntegerField(default=0)
    notes = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]
        constraints = [
            models.CheckConstraint(condition=Q(purchase_cost__gt=0) & Q(financed_amount__gte=0) & Q(emi_amount__gte=0), name="asset_amounts_valid"),
        ]

    def __str__(self):
        return self.name


class EmiPayment(models.Model):
    class Status(models.TextChoices):
        DUE = "due", "Due"
        PAID = "paid", "Paid"
        OVERDUE = "overdue", "Overdue"

    asset = models.ForeignKey(EquipmentAsset, on_delete=models.CASCADE, related_name="emis")
    sequence = models.PositiveSmallIntegerField()
    due_date = models.DateField()
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.DUE)
    paid_at = models.DateTimeField(null=True, blank=True)
    reference = models.CharField(max_length=60, blank=True)

    class Meta:
        ordering = ["due_date", "sequence"]
        indexes = [models.Index(fields=["status", "due_date"])]
        constraints = [models.UniqueConstraint(fields=["asset", "sequence"], name="emi_unique_sequence")]


class SubsidyClaim(models.Model):
    """Tracks a subsidy application. The percent is a configurable EXAMPLE, never a guaranteed entitlement."""

    class Status(models.TextChoices):
        DRAFT = "draft", "Draft"
        APPLIED = "applied", "Applied"
        UNDER_REVIEW = "under_review", "Under review"
        APPROVED = "approved", "Approved"
        RECEIVED = "received", "Received"
        REJECTED = "rejected", "Rejected"

    asset = models.ForeignKey(EquipmentAsset, on_delete=models.CASCADE, related_name="subsidy_claims")
    scheme_name = models.CharField(max_length=150)
    subsidy_percent = models.DecimalField(max_digits=5, decimal_places=2, default=40)
    eligible_cost = models.DecimalField(max_digits=12, decimal_places=2)
    expected_amount = models.DecimalField(max_digits=12, decimal_places=2)
    actual_received = models.DecimalField(max_digits=12, decimal_places=2, null=True, blank=True)
    application_reference = models.CharField(max_length=80, blank=True)
    documents = models.JSONField(default=list, blank=True, help_text='[{"name": "...", "received": false}]')
    status = models.CharField(max_length=15, choices=Status.choices, default=Status.DRAFT)
    notes = models.CharField(max_length=300, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [models.CheckConstraint(condition=Q(subsidy_percent__gte=0) & Q(subsidy_percent__lte=100), name="subsidy_percent_valid")]


class SubsidyStatusEvent(ImmutableModel):
    claim = models.ForeignKey(SubsidyClaim, on_delete=models.CASCADE, related_name="history")
    from_status = models.CharField(max_length=15, blank=True)
    to_status = models.CharField(max_length=15)
    note = models.CharField(max_length=300, blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]
