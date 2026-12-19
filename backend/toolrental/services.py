"""Tool-rental business logic. Views stay thin; every multi-row change is atomic and locks rows in a fixed order
(tool unit -> rental -> ledger)."""
from datetime import timedelta
from decimal import Decimal
from urllib.parse import quote

from django.db import IntegrityError, transaction
from django.db.models import Sum
from django.utils import timezone
from rest_framework import status as http

from bookings.models import Service
from config.exceptions import BusinessError

from . import settlement as engine
from .models import OPEN_STATUSES, DepositLedger, ToolPolicy, ToolRental, ToolRentalPhoto, ToolUnit

L = DepositLedger.Type
METHODS = ("cash", "upi")


def policy_for_engine(policy=None):
    p = policy or ToolPolicy.get()
    return engine.Policy(deposit_amount=p.deposit_amount, late_rate_multiplier=p.late_rate_multiplier,
                         min_billable_days=p.min_billable_days, grace_hours=p.grace_hours)


def default_daily_rate(tool, policy=None):
    if tool.daily_rate:
        return tool.daily_rate
    policy = policy or ToolPolicy.get()
    svc = Service.objects.filter(code=policy.default_daily_rate_service).first()
    if not svc:
        raise BusinessError("No daily rate: set a rate on the tool or create the 'small-tools' service.", code="no_rate",
                            status_code=http.HTTP_400_BAD_REQUEST)
    return svc.unit_price


def _entry(rental, entry_type, amount, **kw):
    amount = engine.money(amount)
    if amount > 0:
        DepositLedger.objects.create(rental=rental, farmer_id=rental.farmer_id, entry_type=entry_type, amount=amount, **kw)


def add_photos(rental, files, stage, caption=""):
    policy = ToolPolicy.get()
    limit = policy.max_photo_mb * 1024 * 1024
    for f in files[:6]:
        if f.size > limit:
            raise BusinessError(f"Photo '{f.name}' is larger than {policy.max_photo_mb} MB.", code="photo_too_large",
                                status_code=http.HTTP_400_BAD_REQUEST)
        if (getattr(f, "content_type", "") or "") not in ("image/jpeg", "image/png", "image/webp"):
            raise BusinessError("Only JPEG, PNG or WebP photos are accepted.", code="photo_type",
                                status_code=http.HTTP_400_BAD_REQUEST)
        photo = ToolRentalPhoto(rental=rental, stage=stage, image=f, caption=caption)
        photo.full_clean()  # runs the extension validator and ImageField's Pillow check
        photo.save()


@transaction.atomic
def checkout_tool(*, tool_id, farmer, expected_return_date, user, deposit_collected=False, deposit_method="",
                  deposit_amount=None, initial_condition="good", initial_notes="", photos=(), now=None):
    now = now or timezone.now()
    policy = ToolPolicy.get()
    tool = ToolUnit.objects.select_for_update().get(pk=tool_id)  # serialises concurrent checkouts of the same tool
    if not tool.is_active or tool.status != ToolUnit.Status.AVAILABLE or tool.rentals.filter(status__in=OPEN_STATUSES).exists():
        raise BusinessError(f"{tool.code} is not available for checkout (status: {tool.get_status_display()}).",
                            code="tool_unavailable")
    if expected_return_date < timezone.localdate(now):
        raise BusinessError("Expected return date cannot be in the past.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    if deposit_collected and deposit_method not in METHODS:
        raise BusinessError("Choose how the deposit was paid (cash or UPI).", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    deposit = policy.deposit_amount if deposit_amount is None else Decimal(deposit_amount)
    try:
        with transaction.atomic():
            rental = ToolRental.objects.create(
                tool=tool, farmer=farmer, checkout_at=now, expected_return_date=expected_return_date,
                daily_rate=default_daily_rate(tool, policy), deposit_amount=deposit, deposit_collected=deposit_collected,
                deposit_method=deposit_method if deposit_collected else "", initial_condition=initial_condition,
                initial_notes=initial_notes, handled_by=user)
    except IntegrityError:
        raise BusinessError(f"{tool.code} is already checked out.", code="tool_unavailable")
    if deposit_collected:
        _entry(rental, L.DEPOSIT_IN, deposit, method=deposit_method, note="Deposit collected at checkout")
    tool.status = ToolUnit.Status.CHECKED_OUT
    if initial_condition == "damaged":
        tool.condition_notes = f"Handed out damaged: {initial_notes}"[:500]
    tool.save(update_fields=["status", "condition_notes"])
    add_photos(rental, photos, "checkout")
    return rental


def deposit_held(rental):
    return rental.deposit_amount if rental.deposit_collected else Decimal("0.00")


def preview_settlement(rental, *, damage_amount=None, returned_at=None, now=None):
    """Settlement preview for an open or returned rental. Never writes."""
    if rental.status in (ToolRental.Status.SETTLED, ToolRental.Status.WRITTEN_OFF) and rental.settlement:
        return {**rental.settlement, "already_settled": True}
    at = returned_at or rental.actual_return_at or now or timezone.now()
    damage = rental.damage_amount if damage_amount is None else damage_amount
    result = engine.compute_settlement(
        daily_rate=rental.daily_rate, checkout_at=rental.checkout_at, expected_return_date=rental.expected_return_date,
        returned_at=at, deposit_held=deposit_held(rental), damage_amount=damage,
        replacement_value=rental.tool.replacement_value, policy=policy_for_engine())
    data = result.as_dict()
    data.update(returned_at=at, expected_return_date=rental.expected_return_date, daily_rate=rental.daily_rate,
                already_settled=False)
    return data


@transaction.atomic
def return_tool(rental_id, *, user, return_condition, return_notes="", damage_description="", returned_at=None,
                photos=(), damage_photos=(), now=None):
    """Counter staff record that the tool is back and in what condition. Money is settled separately by a manager."""
    now = now or timezone.now()
    tool_id = ToolRental.objects.values_list("tool_id", flat=True).get(pk=rental_id)
    tool = ToolUnit.objects.select_for_update().get(pk=tool_id)
    rental = ToolRental.objects.select_for_update().get(pk=rental_id)
    if rental.status not in OPEN_STATUSES:
        raise BusinessError("This rental has already been returned.", code="already_returned")
    at = returned_at or now
    if at < rental.checkout_at or at > now + timedelta(minutes=5):
        raise BusinessError("Return time must be between checkout and now.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    rental.actual_return_at = at
    rental.return_condition = return_condition
    rental.return_notes = return_notes
    rental.damage_description = damage_description
    rental.status = ToolRental.Status.RETURNED
    rental.save()
    tool.status = ToolUnit.Status.DAMAGED if return_condition == "damaged" else ToolUnit.Status.AVAILABLE
    tool.condition_notes = (damage_description or return_notes) if return_condition != "good" else tool.condition_notes
    tool.save(update_fields=["status", "condition_notes"])
    add_photos(rental, photos, "return")
    add_photos(rental, damage_photos, "damage")
    return rental


@transaction.atomic
def settle_rental(rental_id, *, user, damage_amount=0, damage_description=None, refund_method="cash", now=None):
    """Apply the settlement atomically. Idempotent: a second call returns the stored result unchanged."""
    rental = ToolRental.objects.select_for_update().select_related("tool").get(pk=rental_id)
    if rental.status in (ToolRental.Status.SETTLED, ToolRental.Status.WRITTEN_OFF):
        return rental, {**rental.settlement, "already_settled": True}
    if rental.status != ToolRental.Status.RETURNED:
        raise BusinessError("Record the return first, then settle.", code="not_returned")
    if Decimal(damage_amount or 0) < 0:
        raise BusinessError("Damage amount cannot be negative.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    if Decimal(damage_amount or 0) > 0 and rental.return_condition != "damaged" and not (damage_description or rental.damage_description):
        raise BusinessError("Describe the damage before charging for it.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    if refund_method not in METHODS:
        raise BusinessError("Refund method must be cash or UPI.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    result = engine.compute_settlement(
        daily_rate=rental.daily_rate, checkout_at=rental.checkout_at, expected_return_date=rental.expected_return_date,
        returned_at=rental.actual_return_at, deposit_held=deposit_held(rental), damage_amount=damage_amount,
        replacement_value=rental.tool.replacement_value, policy=policy_for_engine())
    held = deposit_held(rental)
    _entry(rental, L.RENTAL_CHARGE, result.rental_charge, note=f"{result.rental_days} day(s)")
    _entry(rental, L.LATE_CHARGE, result.late_charge, note=f"{result.late_days} late day(s)")
    _entry(rental, L.DAMAGE, result.damage_charge, note=(damage_description or rental.damage_description)[:200])
    _entry(rental, L.REFUND, result.refund_due, method=refund_method, note="Remaining deposit returned")
    _entry(rental, L.BALANCE_DUE, result.outstanding, note="Charges above the deposit")
    now = now or timezone.now()
    snapshot = result.as_dict()
    snapshot.update(returned_at=rental.actual_return_at, expected_return_date=rental.expected_return_date,
                    daily_rate=rental.daily_rate, already_settled=False, deposit_held=held)
    rental.damage_amount = result.damage_charge
    rental.damage_authorised_by = user if result.damage_charge > 0 else None
    if damage_description is not None:
        rental.damage_description = damage_description
    rental.balance_due = result.outstanding
    rental.settled_at = now
    rental.status = ToolRental.Status.SETTLED
    rental.settlement = _jsonable(snapshot)
    rental.save()
    return rental, {**rental.settlement}


class _Encoder(__import__("django.core.serializers.json", fromlist=["x"]).DjangoJSONEncoder):
    def default(self, o):
        return float(o) if isinstance(o, Decimal) else super().default(o)  # numbers, like the rest of the API


def _jsonable(obj):
    import json
    return json.loads(json.dumps(obj, cls=_Encoder))


@transaction.atomic
def record_payment(rental_id, amount, method, reference=""):
    """Farmer pays (part of) a balance_due. Overpayment is rejected."""
    amount = engine.money(amount)
    if amount <= 0:
        raise BusinessError("Payment must be greater than zero.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    if method not in METHODS:
        raise BusinessError("Payment method must be cash or UPI.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    rental = ToolRental.objects.select_for_update().get(pk=rental_id)
    if amount > rental.balance_due:
        raise BusinessError(f"Payment exceeds the balance due ({rental.balance_due}).", code="overpayment")
    rental.balance_due -= amount
    rental.save(update_fields=["balance_due"])
    _entry(rental, L.BALANCE_PAYMENT, amount, method=method, reference=reference, note="Balance paid by farmer")
    return {"rental": rental.pk, "paid": amount, "balance_due": rental.balance_due}


@transaction.atomic
def mark_unreachable(rental_id, note=""):
    rental = ToolRental.objects.select_for_update().get(pk=rental_id)
    if rental.status != ToolRental.Status.OPEN:
        raise BusinessError("Only a tool that is still out can be marked unreachable.", code="invalid_transition")
    rental.status = ToolRental.Status.UNREACHABLE
    rental.unreachable_note = note
    rental.save(update_fields=["status", "unreachable_note"])
    return rental


@transaction.atomic
def write_off(rental_id, *, user, loss_amount=0, note="", now=None):
    """Manager decision for a tool that will not come back. POLICY: the whole deposit is retained; the farmer also
    owes any charges (rental + late to today, plus the tool-loss amount) above the deposit."""
    now = now or timezone.now()
    tool_id = ToolRental.objects.values_list("tool_id", flat=True).get(pk=rental_id)
    tool = ToolUnit.objects.select_for_update().get(pk=tool_id)
    rental = ToolRental.objects.select_for_update().get(pk=rental_id)
    if rental.status not in OPEN_STATUSES:
        raise BusinessError("Only a tool that is still out can be written off.", code="invalid_transition")
    loss = Decimal(loss_amount or 0)
    if loss < 0:
        raise BusinessError("Loss amount cannot be negative.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    result = engine.compute_settlement(
        daily_rate=rental.daily_rate, checkout_at=rental.checkout_at, expected_return_date=rental.expected_return_date,
        returned_at=now, deposit_held=deposit_held(rental), damage_amount=loss,
        replacement_value=rental.tool.replacement_value, policy=policy_for_engine())
    held = deposit_held(rental)
    outstanding = max(Decimal("0.00"), result.total_charges - held)
    _entry(rental, L.RENTAL_CHARGE, result.rental_charge, note="Written off")
    _entry(rental, L.LATE_CHARGE, result.late_charge, note=f"{result.late_days} late day(s) to write-off")
    _entry(rental, L.DAMAGE, result.damage_charge, note="Tool loss")
    retained_beyond_charges = max(Decimal("0.00"), held - result.total_charges)
    _entry(rental, L.FORFEIT, retained_beyond_charges, note="Deposit retained under write-off policy")
    _entry(rental, L.BALANCE_DUE, outstanding, note="Charges above the deposit")
    snap = result.as_dict()
    snap.update(refund_due=Decimal("0.00"), outstanding=outstanding, deposit_applied=held,
                deposit_retained_extra=retained_beyond_charges, returned_at=None, already_settled=False,
                expected_return_date=rental.expected_return_date, daily_rate=rental.daily_rate, deposit_held=held)
    snap["explanation"] = snap["explanation"][:3] + [
        f"Write-off: the full deposit of {held} is retained (no refund). Charges above it ({outstanding}) remain owed."]
    rental.status = ToolRental.Status.WRITTEN_OFF
    rental.damage_amount = result.damage_charge
    rental.damage_authorised_by = user
    rental.unreachable_note = note or rental.unreachable_note
    rental.balance_due = outstanding
    rental.settled_at = now
    rental.settlement = _jsonable(snap)
    rental.save()
    tool.status = ToolUnit.Status.LOST
    tool.save(update_fields=["status"])
    return rental


# ---------- reads ----------

def days_overdue(rental, now=None):
    """Derived, never stored. Zero once the rental is no longer open."""
    if not rental.is_open:
        return 0
    return engine.overdue_days(rental.expected_return_date, now or timezone.now(), ToolPolicy.get().grace_hours)


def unit_display_status(unit, open_rental, now=None):
    if open_rental is not None and days_overdue(open_rental, now) > 0:
        return "overdue"
    return unit.status


def chase_message(rental, now=None):
    """DRAFT reminder text for staff to copy/send. The app never sends anything."""
    days = days_overdue(rental, now)
    f, t = rental.farmer, rental.tool
    en = (f"Namaste {f.name}, this is Dharti Agri Rentals. Our {t.name} ({t.code}) was due back on "
          f"{rental.expected_return_date:%d %b}. It is now {days} day(s) late. Please return it today. "
          "Late days are charged separately; the rest of your deposit is returned. Thank you.")
    hi = (f"नमस्ते {f.name} जी, धरती एग्री रेंटल्स से। हमारा {t.name} ({t.code}) {rental.expected_return_date:%d %b} को "
          f"लौटाना था, अब {days} दिन की देरी हो चुकी है। कृपया आज ही लौटाएँ। देरी के दिनों का शुल्क अलग से लगता है, "
          "बाकी जमानत राशि वापस मिलेगी। धन्यवाद।")
    digits = "".join(c for c in f.phone if c.isdigit())[-10:]
    return {"draft": True, "note": "Draft only. Nothing has been sent.", "days_overdue": days, "english": en, "hindi": hi,
            "tel_link": f"tel:+91{digits}", "whatsapp_link": f"https://wa.me/91{digits}?text={quote(hi)}",
            "phone": f.phone}


def ledger_entries(farmer):
    """Digital Khata contract: list of dict(date, type, ref, debit, credit, description) for one farmer.
    debit = the farmer owes us (charges); credit = the farmer paid us. A deposit refund or retained deposit is the reverse of the
    deposit and so appears as a debit; a rental's lines net to what the farmer still owes. Only CLOSED rentals
    (settled / written off) are included: while a tool is out the deposit is a liability, not a farmer balance.
    balance_due rows are informational and not repeated here (the charges already carry them)."""
    rows = []
    qs = DepositLedger.objects.filter(farmer=farmer, rental__status__in=(ToolRental.Status.SETTLED, ToolRental.Status.WRITTEN_OFF)) \
        .select_related("rental__tool").order_by("created_at", "id")
    credit_types = (L.DEPOSIT_IN, L.BALANCE_PAYMENT)
    debit_types = (L.RENTAL_CHARGE, L.LATE_CHARGE, L.DAMAGE, L.REFUND, L.FORFEIT)
    for e in qs:
        if e.entry_type in credit_types:
            debit, credit = Decimal("0.00"), e.amount
        elif e.entry_type in debit_types:
            debit, credit = e.amount, Decimal("0.00")
        else:
            continue  # balance_due is informational (the charges already carry it)
        rows.append({"date": e.created_at, "type": f"tool_{e.entry_type}", "ref": f"TOOL-{e.rental_id}",
                     "debit": debit, "credit": credit,
                     "description": f"{e.rental.tool.code}: {e.get_entry_type_display()}" + (f" - {e.note}" if e.note else "")})
    return rows


def money_summary():
    """Manager dashboard: deposits are a liability, kept apart from recognised revenue."""
    s = lambda *types: DepositLedger.objects.filter(entry_type__in=types).aggregate(t=Sum("amount"))["t"] or Decimal("0.00")
    # A deposit is a liability from collection until it is applied/refunded/retained at settlement.
    unsettled = ToolRental.objects.filter(status__in=(*OPEN_STATUSES, ToolRental.Status.RETURNED))
    held = sum((deposit_held(r) for r in unsettled), Decimal("0.00"))
    open_qs = ToolRental.objects.filter(status__in=OPEN_STATUSES)
    return {
        "deposits_held": held,
        "deposits_held_on_tools_out": sum((deposit_held(r) for r in open_qs), Decimal("0.00")),
        "rental_revenue": s(L.RENTAL_CHARGE), "late_revenue": s(L.LATE_CHARGE), "damage_recovered": s(L.DAMAGE),
        "revenue_recognised": s(L.RENTAL_CHARGE, L.LATE_CHARGE),
        "refunds_paid": s(L.REFUND),
        "receivables": ToolRental.objects.filter(balance_due__gt=0).aggregate(t=Sum("balance_due"))["t"] or Decimal("0.00"),
    }
