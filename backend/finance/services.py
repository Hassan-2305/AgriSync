import uuid
from datetime import timedelta
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework import status as http

from bookings.services import money
from config.exceptions import BusinessError

from .models import CreditNote, FinanceSetting, Invoice, InvoiceLine, Payment, TaxConfig


def _bad(message, code="validation_error"):
    return BusinessError(message, code=code, status_code=http.HTTP_400_BAD_REQUEST)


def tax_for_service(service):
    """(rate %, note). A per-service TaxConfig wins; otherwise the FinanceSetting default (0% = no GST)."""
    settings_row = FinanceSetting.get()
    config = TaxConfig.objects.filter(service=service).first()
    if config:
        return config.rate, config.note or ("No GST applied" if config.rate == 0 else f"GST {config.rate}% applied (configured)")
    rate = settings_row.default_tax_rate
    note = settings_row.default_tax_note if rate == 0 else f"Tax {rate}% applied (default configuration)"
    return rate, note


def compute_totals(invoice):
    """Recompute tax and total from the stored components. Decimal only; returns (tax_amount, total)."""
    taxable = invoice.base_amount + invoice.extra_charges - invoice.discount_amount
    tax = money(taxable * invoice.tax_rate / Decimal("100")) if invoice.tax_rate else Decimal("0.00")
    total = invoice.base_amount + invoice.extra_charges - invoice.discount_amount + tax - invoice.credited_amount
    return tax, money(total)


def refresh_status(invoice):
    if invoice.amount_paid >= invoice.total_amount:
        invoice.status = Invoice.Status.PAID
    elif invoice.amount_paid > 0:
        invoice.status = Invoice.Status.PARTIAL
    else:
        invoice.status = Invoice.Status.UNPAID


def create_invoice_for_booking(booking):
    """
    One invoice per booking. Base = CONFIRMED quantity x the rate agreed at booking time (+ tax only if configured).
    get_or_create + the OneToOne constraint means a retried completion cannot create a duplicate.
    """
    base = money(booking.actual_quantity * booking.agreed_rate)
    rate, note = tax_for_service(booking.service)
    tax = money(base * rate / Decimal("100")) if rate else Decimal("0.00")
    due = timezone.localdate() + timedelta(days=FinanceSetting.get().default_credit_days)
    invoice, created = Invoice.objects.get_or_create(
        booking=booking,
        defaults={"farmer": booking.farmer, "total_amount": base + tax, "base_amount": base, "tax_rate": rate,
                  "tax_amount": tax, "tax_note": note, "due_date": due},
    )
    if created:
        invoice.reference = f"INV-{invoice.pk:05d}"
        invoice.save(update_fields=["reference"])
    return invoice


def _lock(invoice):
    return Invoice.objects.select_for_update().get(pk=invoice.pk)


@transaction.atomic
def record_payment(invoice, *, amount, method, reference="", paid_at=None, idempotency_key=None, recorded_by=None):
    """
    Add a payment (partial payments allowed). Locks the invoice row so two payments cannot overpay it.
    UPI is only RECORDED here (the UTR is typed by staff); nothing is processed or verified with a bank.
    A repeated call with the same idempotency_key returns the original payment (payment.replayed = True).
    """
    invoice = _lock(invoice)
    key = (idempotency_key or "").strip() or None
    if key:
        existing = Payment.objects.filter(idempotency_key=key).first()
        if existing:
            if existing.invoice_id != invoice.id:
                raise BusinessError("This payment key was already used for a different invoice.", code="duplicate_key")
            existing.replayed = True
            return existing
    amount = money(Decimal(amount))
    if amount <= 0:
        raise _bad("Payment amount must be greater than zero.")
    if amount > invoice.outstanding:
        raise BusinessError(
            f"Payment of Rs {amount} exceeds the outstanding balance of Rs {invoice.outstanding}.",
            code="overpayment", status_code=http.HTTP_400_BAD_REQUEST,
        )
    payment = Payment.objects.create(
        invoice=invoice, amount=amount, method=method, reference=reference, paid_at=paid_at or timezone.now(),
        idempotency_key=key, recorded_by=recorded_by,
    )
    invoice.amount_paid += amount
    refresh_status(invoice)
    invoice.save(update_fields=["amount_paid", "status"])
    payment.replayed = False
    return payment


def record_farmer_payment(farmer, *, amount, method, reference="", paid_at=None, idempotency_key=None, recorded_by=None):
    """
    One payment from a farmer spread over their open invoices, oldest first (FIFO).
    Returns (list_of_payments, replayed). Rejects an amount larger than everything they owe on invoices.
    """
    amount = money(Decimal(amount))
    if amount <= 0:
        raise _bad("Payment amount must be greater than zero.")
    key = (idempotency_key or "").strip() or None
    if key and len(key) > 60:
        raise _bad("Payment key is too long (60 characters max).")
    with transaction.atomic():
        if key:
            prior = list(Payment.objects.filter(idempotency_key__startswith=f"{key}:", invoice__farmer=farmer))
            if prior:
                return prior, True
        invoices = list(
            Invoice.objects.select_for_update().filter(farmer=farmer, status__in=["unpaid", "partial"]).order_by("created_at", "id")
        )
        owed = sum((i.outstanding for i in invoices), Decimal("0"))
        if amount > owed:
            raise BusinessError(
                f"Payment of Rs {amount} exceeds what this farmer owes on invoices (Rs {owed}).",
                code="overpayment", status_code=http.HTTP_400_BAD_REQUEST,
            )
        payments, remaining = [], amount
        for inv in invoices:
            if remaining <= 0:
                break
            part = min(remaining, inv.outstanding)
            payments.append(record_payment(
                inv, amount=part, method=method, reference=reference, paid_at=paid_at,
                idempotency_key=f"{key}:{inv.pk}" if key else None, recorded_by=recorded_by,
            ))
            remaining -= part
        return payments, False


@transaction.atomic
def add_invoice_line(invoice, *, kind, description, amount, reason, user):
    """Authorised extra charge or discount. Written as a new immutable row; the invoice totals are recomputed."""
    invoice = _lock(invoice)
    amount = money(Decimal(amount))
    if amount <= 0:
        raise _bad("Amount must be greater than zero.")
    if not (reason or "").strip():
        raise _bad("A reason is required for every adjustment.")
    if kind not in InvoiceLine.Kind.values:
        raise _bad("Unknown adjustment type.")
    if kind == InvoiceLine.Kind.CHARGE:
        invoice.extra_charges += amount
    else:
        invoice.discount_amount += amount
    tax, total = compute_totals(invoice)
    if total < invoice.amount_paid:
        raise BusinessError(
            "This adjustment would make the invoice smaller than what has already been paid. Use a credit note and refund process instead.",
            code="adjustment_exceeds_paid", status_code=http.HTTP_400_BAD_REQUEST,
        )
    line = InvoiceLine.objects.create(invoice=invoice, kind=kind, description=description, amount=amount, reason=reason.strip(), authorised_by=user)
    invoice.tax_amount, invoice.total_amount = tax, total
    refresh_status(invoice)
    invoice.save(update_fields=["extra_charges", "discount_amount", "tax_amount", "total_amount", "status"])
    return line


@transaction.atomic
def add_credit_note(invoice, *, amount, reason, user):
    """Authorised correction. Cannot exceed what is still outstanding (paid money is never silently taken back)."""
    invoice = _lock(invoice)
    amount = money(Decimal(amount))
    if amount <= 0:
        raise _bad("Credit amount must be greater than zero.")
    if not (reason or "").strip():
        raise _bad("A reason is required for a credit note.")
    if amount > invoice.outstanding:
        raise BusinessError(
            f"A credit note of Rs {amount} exceeds the outstanding balance of Rs {invoice.outstanding}.",
            code="credit_exceeds_outstanding", status_code=http.HTTP_400_BAD_REQUEST,
        )
    note = CreditNote.objects.create(invoice=invoice, reference=f"TMP-{uuid.uuid4().hex[:12]}", amount=amount, reason=reason.strip(), authorised_by=user)
    CreditNote.objects.filter(pk=note.pk).update(reference=f"CN-{note.pk:05d}")  # queryset update: row is created once, reference derived from pk
    note.reference = f"CN-{note.pk:05d}"
    invoice.credited_amount += amount
    invoice.total_amount -= amount
    refresh_status(invoice)
    invoice.save(update_fields=["credited_amount", "total_amount", "status"])
    return note


@transaction.atomic
def set_payment_terms(invoice, *, due_date=None, deferred_until_harvest=None, expected_payment_date=None):
    """Set the due date / 'will pay after harvest' promise. Does not touch amounts."""
    invoice = _lock(invoice)
    cfg = FinanceSetting.get()
    if deferred_until_harvest is not None:
        invoice.deferred_until_harvest = bool(deferred_until_harvest)
    if expected_payment_date is not None:
        invoice.expected_payment_date = expected_payment_date
    if invoice.deferred_until_harvest and not invoice.expected_payment_date:
        invoice.expected_payment_date = timezone.localdate() + timedelta(days=cfg.harvest_deferral_days)
    if due_date is not None:
        invoice.due_date = due_date
    elif invoice.deferred_until_harvest and invoice.expected_payment_date:
        invoice.due_date = invoice.expected_payment_date  # reminders wait until the promised date
    invoice.save(update_fields=["deferred_until_harvest", "expected_payment_date", "due_date"])
    return invoice
