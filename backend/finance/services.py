from decimal import Decimal

from django.db import transaction
from django.utils import timezone
from rest_framework import status as http

from bookings.services import money
from config.exceptions import BusinessError

from .models import Invoice, Payment


def create_invoice_for_booking(booking):
    """
    One invoice per booking. Total = CONFIRMED quantity x the rate agreed at booking time.
    get_or_create + the OneToOne constraint means a retried completion cannot create a duplicate.
    """
    total = money(booking.actual_quantity * booking.agreed_rate)
    invoice, created = Invoice.objects.get_or_create(
        booking=booking, defaults={"farmer": booking.farmer, "total_amount": total}
    )
    if created:
        invoice.reference = f"INV-{invoice.pk:05d}"
        invoice.save(update_fields=["reference"])
    return invoice


@transaction.atomic
def record_payment(invoice, *, amount, method, reference="", paid_at=None):
    """Add a payment (partial payments allowed). Locks the invoice row so two payments cannot overpay it."""
    invoice = Invoice.objects.select_for_update().get(pk=invoice.pk)
    amount = money(Decimal(amount))
    if amount <= 0:
        raise BusinessError("Payment amount must be greater than zero.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    if amount > invoice.outstanding:
        raise BusinessError(
            f"Payment of ₹{amount} exceeds the outstanding balance of ₹{invoice.outstanding}.",
            code="overpayment", status_code=http.HTTP_400_BAD_REQUEST,
        )
    payment = Payment.objects.create(
        invoice=invoice, amount=amount, method=method, reference=reference, paid_at=paid_at or timezone.now()
    )
    invoice.amount_paid += amount
    invoice.status = Invoice.Status.PAID if invoice.amount_paid == invoice.total_amount else Invoice.Status.PARTIAL
    invoice.save(update_fields=["amount_paid", "status"])
    return payment
