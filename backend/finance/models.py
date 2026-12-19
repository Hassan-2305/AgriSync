from django.db import models
from django.db.models import F, Q


class Invoice(models.Model):
    class Status(models.TextChoices):
        UNPAID = "unpaid", "Unpaid"
        PARTIAL = "partial", "Partially paid"
        PAID = "paid", "Paid"

    reference = models.CharField(max_length=20, unique=True)
    # OneToOne = the database itself refuses a second invoice for the same booking.
    booking = models.OneToOneField("bookings.Booking", on_delete=models.PROTECT, related_name="invoice")
    farmer = models.ForeignKey("farmers.Farmer", on_delete=models.PROTECT, related_name="invoices")
    total_amount = models.DecimalField(max_digits=12, decimal_places=2)
    amount_paid = models.DecimalField(max_digits=12, decimal_places=2, default=0)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.UNPAID)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["status"]), models.Index(fields=["created_at"])]
        constraints = [
            models.CheckConstraint(condition=Q(total_amount__gte=0), name="invoice_total_non_negative"),
            models.CheckConstraint(condition=Q(amount_paid__gte=0) & Q(amount_paid__lte=F("total_amount")), name="invoice_paid_within_total"),
        ]

    @property
    def outstanding(self):
        return self.total_amount - self.amount_paid

    def __str__(self):
        return f"{self.reference} ₹{self.total_amount}"


class Payment(models.Model):
    class Method(models.TextChoices):
        CASH = "cash", "Cash"
        UPI = "upi", "UPI"

    invoice = models.ForeignKey(Invoice, on_delete=models.PROTECT, related_name="payments")
    amount = models.DecimalField(max_digits=12, decimal_places=2)
    method = models.CharField(max_length=10, choices=Method.choices)
    paid_at = models.DateTimeField()
    reference = models.CharField(max_length=60, blank=True, help_text="UPI transaction id / receipt number")

    class Meta:
        ordering = ["-paid_at"]
        constraints = [models.CheckConstraint(condition=Q(amount__gt=0), name="payment_amount_positive")]

    def __str__(self):
        return f"₹{self.amount} {self.method} for {self.invoice.reference}"
