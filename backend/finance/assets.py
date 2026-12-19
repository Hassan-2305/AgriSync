"""Equipment loans (EMI schedule) and subsidy-claim tracking. Lightweight on purpose: it tracks, it does not file claims."""
import calendar
from datetime import date, timedelta
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from bookings.services import money
from config.exceptions import BusinessError

from .models import EmiPayment, EquipmentAsset, SubsidyClaim, SubsidyStatusEvent

# Example checklist only: the real list depends on the scheme. Staff can edit it per claim.
DEFAULT_DOCUMENTS = [
    "Application form", "Dealer quotation / invoice", "Aadhaar and land record", "Bank passbook / cancelled cheque",
    "Delivery and inspection report",
]


def add_months(start, months):
    """Same day-of-month N months later, clamped to the month length (31 Jan + 1 month = 28/29 Feb)."""
    month_index = start.month - 1 + months
    year, month = start.year + month_index // 12, month_index % 12 + 1
    return date(year, month, min(start.day, calendar.monthrange(year, month)[1]))


@transaction.atomic
def generate_emi_schedule(asset):
    """One row per month for the tenure. Safe to call twice: an existing schedule is never rewritten."""
    asset = EquipmentAsset.objects.select_for_update().get(pk=asset.pk)
    if asset.emis.exists():
        return list(asset.emis.all())
    if not (asset.tenure_months and asset.first_due_date and asset.emi_amount > 0):
        raise BusinessError("Add the EMI amount, first due date and tenure to build a schedule.", code="validation_error", status_code=400)
    rows = [
        EmiPayment(asset=asset, sequence=i + 1, due_date=add_months(asset.first_due_date, i), amount=asset.emi_amount)
        for i in range(asset.tenure_months)
    ]
    EmiPayment.objects.bulk_create(rows)
    sync_overdue()
    return list(asset.emis.all())


def sync_overdue(today=None):
    """Unpaid EMIs past their due date become 'overdue' (idempotent bulk update)."""
    today = today or timezone.localdate()
    return EmiPayment.objects.filter(status=EmiPayment.Status.DUE, due_date__lt=today).update(status=EmiPayment.Status.OVERDUE)


@transaction.atomic
def mark_emi_paid(emi, *, reference="", paid_at=None):
    emi = EmiPayment.objects.select_for_update().get(pk=emi.pk)
    if emi.status == EmiPayment.Status.PAID:
        raise BusinessError("This EMI is already marked paid.", code="already_paid")
    emi.status, emi.paid_at, emi.reference = EmiPayment.Status.PAID, paid_at or timezone.now(), reference
    emi.save(update_fields=["status", "paid_at", "reference"])
    return emi


def obligations(days=30, today=None):
    """Upcoming and overdue EMIs for the owner's 'what is due' panel."""
    today = today or timezone.localdate()
    sync_overdue(today)
    base = EmiPayment.objects.exclude(status=EmiPayment.Status.PAID).select_related("asset")
    overdue = list(base.filter(due_date__lt=today).order_by("due_date"))
    upcoming = list(base.filter(due_date__gte=today, due_date__lte=today + timedelta(days=days)).order_by("due_date"))
    return {
        "days": days, "overdue": overdue, "upcoming": upcoming,
        "overdue_total": sum((e.amount for e in overdue), Decimal("0")),
        "upcoming_total": sum((e.amount for e in upcoming), Decimal("0")),
    }


def expected_subsidy(eligible_cost, percent):
    return money(Decimal(eligible_cost) * Decimal(percent) / Decimal("100"))


@transaction.atomic
def create_subsidy_claim(asset, *, scheme_name, subsidy_percent=Decimal("40"), eligible_cost=None, application_reference="",
                         documents=None, notes="", user=None):
    cost = Decimal(eligible_cost) if eligible_cost is not None else asset.purchase_cost
    docs = documents if documents is not None else [{"name": n, "received": False} for n in DEFAULT_DOCUMENTS]
    claim = SubsidyClaim.objects.create(
        asset=asset, scheme_name=scheme_name, subsidy_percent=subsidy_percent, eligible_cost=cost,
        expected_amount=expected_subsidy(cost, subsidy_percent), application_reference=application_reference,
        documents=docs, notes=notes,
    )
    SubsidyStatusEvent.objects.create(claim=claim, from_status="", to_status=claim.status, note="Claim created", created_by=user)
    return claim


ALLOWED = {
    "draft": {"applied"},
    "applied": {"under_review", "approved", "rejected"},
    "under_review": {"approved", "rejected"},
    "approved": {"received", "rejected"},
    "received": set(),
    "rejected": {"draft"},  # may be corrected and re-filed
}


@transaction.atomic
def advance_subsidy(claim, to_status, *, note="", user=None, actual_received=None, application_reference=None):
    claim = SubsidyClaim.objects.select_for_update().get(pk=claim.pk)
    if to_status not in ALLOWED[claim.status]:
        raise BusinessError(f"A claim cannot move from '{claim.status}' to '{to_status}'.", code="invalid_transition")
    if application_reference is not None:
        claim.application_reference = application_reference
    if to_status == "applied" and not (claim.application_reference or "").strip():
        raise BusinessError("Enter the application / acknowledgement number before marking it applied.", code="validation_error", status_code=400)
    if to_status == "received":
        if actual_received is None or Decimal(actual_received) <= 0:
            raise BusinessError("Enter the amount actually received.", code="validation_error", status_code=400)
        claim.actual_received = money(Decimal(actual_received))
    old, claim.status = claim.status, to_status
    claim.save()
    SubsidyStatusEvent.objects.create(claim=claim, from_status=old, to_status=to_status, note=note, created_by=user)
    return claim


@transaction.atomic
def set_document(claim, *, name, received):
    claim = SubsidyClaim.objects.select_for_update().get(pk=claim.pk)
    docs = list(claim.documents)
    for doc in docs:
        if doc["name"] == name:
            doc["received"] = bool(received)
            break
    else:
        docs.append({"name": name, "received": bool(received)})
    claim.documents = docs
    claim.save(update_fields=["documents", "updated_at"])
    return claim
