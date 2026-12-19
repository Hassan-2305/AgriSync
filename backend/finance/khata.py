"""
Digital Khata: a farmer's credit ledger built ONLY from real rows (invoices, payments, credit notes and, when the
tool-rental module provides them, tool-rental receivables). Nothing here is stored twice or estimated.

Sign convention: debit = farmer owes more, credit = farmer owes less. Balance > 0 means the farmer owes money.
"""
from datetime import date, datetime, time
from decimal import Decimal
from urllib.parse import quote

from django.db.models import Count, DecimalField, ExpressionWrapper, F, Q, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone

from bookings.services import money
from config.exceptions import BusinessError
from farmers.models import Farmer

from .models import CreditNote, Invoice, Payment, ReminderLog

D0 = Decimal("0.00")
_MONEY = DecimalField(max_digits=14, decimal_places=2)
_OWED = ExpressionWrapper(F("total_amount") - F("amount_paid"), output_field=_MONEY)
_FARMER_OWED = ExpressionWrapper(F("invoices__total_amount") - F("invoices__amount_paid"), output_field=_MONEY)  # same, from the Farmer side
TYPE_ORDER = {"invoice": 0, "tool_rental": 1, "payment": 2, "credit_note": 3}


def _aware(value):
    """Ledger rows come from different sources (date or datetime): normalise to an aware datetime."""
    if isinstance(value, datetime):
        return value if timezone.is_aware(value) else timezone.make_aware(value)
    if isinstance(value, date):
        return timezone.make_aware(datetime.combine(value, time(12, 0)))
    raise ValueError(f"Unsupported ledger date: {value!r}")


def tool_rental_entries(farmer):
    """
    Tool-rental receivables from toolrental.services.ledger_entries(farmer): a list of
    dict(date, type, ref, debit, credit, description). Missing module/function = no tool-rental rows (not an error).
    """
    try:
        from toolrental.services import ledger_entries
    except (ImportError, AttributeError):
        return []
    rows = []
    for row in ledger_entries(farmer) or []:
        rows.append({
            "date": _aware(row["date"]), "type": "tool_rental", "ref": row.get("ref", ""),
            "debit": money(row.get("debit") or 0), "credit": money(row.get("credit") or 0),
            "description": row.get("description", "Tool rental"),
            "sub_type": row.get("type", ""),
        })
    return rows


def _invoice_description(inv):
    parts = [inv.booking.service.name]
    if inv.booking.actual_quantity is not None:
        parts.append(f"{inv.booking.actual_quantity.normalize():f} {inv.booking.service.billing_unit}")
    if inv.extra_charges:
        parts.append(f"+Rs {inv.extra_charges} extra")
    if inv.discount_amount:
        parts.append(f"-Rs {inv.discount_amount} discount")
    return " - ".join(parts)


def ledger(farmer, date_from=None, date_to=None):
    """Chronological ledger with a running balance. date_from/date_to are dates; earlier rows become the opening balance."""
    invoices = list(Invoice.objects.filter(farmer=farmer).select_related("booking__service"))
    payments = Payment.objects.filter(invoice__farmer=farmer).select_related("invoice")
    notes = CreditNote.objects.filter(invoice__farmer=farmer).select_related("invoice")
    today = timezone.localdate()
    rows = []
    for inv in invoices:
        rows.append({
            "date": inv.created_at, "type": "invoice", "ref": inv.reference, "invoice_id": inv.id,
            "debit": inv.total_amount + inv.credited_amount, "credit": D0,
            "description": _invoice_description(inv), "due_date": inv.due_date, "outstanding": inv.outstanding,
            "overdue": inv.outstanding > 0 and inv.due_date is not None and inv.due_date < today,
            "deferred_until_harvest": inv.deferred_until_harvest, "expected_payment_date": inv.expected_payment_date,
        })
    for pay in payments:
        label = "UPI (recorded)" if pay.method == "upi" else "Cash"
        rows.append({
            "date": pay.paid_at, "type": "payment", "ref": pay.invoice.reference, "invoice_id": pay.invoice_id,
            "debit": D0, "credit": pay.amount, "description": f"{label} payment" + (f" - ref {pay.reference}" if pay.reference else ""),
            "method": pay.method, "payment_reference": pay.reference,
        })
    for note in notes:
        rows.append({
            "date": note.created_at, "type": "credit_note", "ref": note.reference, "invoice_id": note.invoice_id,
            "debit": D0, "credit": note.amount, "description": f"Credit note on {note.invoice.reference}: {note.reason}",
        })
    rows.extend(tool_rental_entries(farmer))
    rows.sort(key=lambda r: (r["date"], TYPE_ORDER.get(r["type"], 9), r.get("invoice_id") or 0))

    start = _aware(date_from) if date_from else None
    end = _aware(datetime.combine(date_to, time(23, 59, 59))) if date_to else None
    opening, balance, shown = D0, D0, []
    for row in rows:
        balance = money(balance + row["debit"] - row["credit"])
        if start and row["date"] < start:
            opening = balance
            continue
        if end and row["date"] > end:
            continue
        shown.append({**row, "balance": balance})
    closing = shown[-1]["balance"] if shown else opening
    total_balance = money(balance)  # the farmer's balance today, whatever the date filter
    return {
        "entries": shown, "opening_balance": opening, "closing_balance": closing, "balance": total_balance,
        "total_debit": money(sum((r["debit"] for r in shown), D0)), "total_credit": money(sum((r["credit"] for r in shown), D0)),
    }


def open_invoices(farmer):
    return list(Invoice.objects.filter(farmer=farmer, status__in=["unpaid", "partial"]).select_related("booking__service").order_by("due_date", "created_at"))


def farmer_summary(farmer):
    today = timezone.localdate()
    open_invs = open_invoices(farmer)
    led = ledger(farmer)
    invoice_outstanding = money(sum((i.outstanding for i in open_invs), D0))
    overdue = [i for i in open_invs if i.due_date and i.due_date < today]
    dated = [i.due_date for i in open_invs if i.due_date and i.due_date >= today]
    return {
        "balance": led["balance"],
        "invoice_outstanding": invoice_outstanding,
        "tool_rental_balance": money(led["balance"] - invoice_outstanding),
        "overdue_amount": money(sum((i.outstanding for i in overdue), D0)),
        "overdue_invoices": len(overdue),
        "open_invoices": len(open_invs),
        "next_due_date": min(dated) if dated else None,
        "deferred_until_harvest": any(i.deferred_until_harvest for i in open_invs),
        "expected_payment_date": min((i.expected_payment_date for i in open_invs if i.expected_payment_date), default=None),
        "last_reminder_at": (ReminderLog.objects.filter(farmer=farmer).values_list("created_at", flat=True).first()),
    }


def farmer_list(search="", village=None, only_owing=False, limit=60):
    """Farmers with their invoice dues, biggest balance first. Tool-rental dues appear in the detail ledger."""
    today = timezone.localdate()
    qs = Farmer.objects.select_related("village")
    if search:
        qs = qs.filter(Q(name__icontains=search) | Q(phone__icontains=search) | Q(village__name__icontains=search))
    if village:
        qs = qs.filter(village_id=village)
    qs = qs.annotate(
        outstanding=Coalesce(Sum(_FARMER_OWED, filter=Q(invoices__status__in=["unpaid", "partial"])), D0, output_field=_MONEY),
        overdue=Coalesce(Sum(_FARMER_OWED, filter=Q(invoices__status__in=["unpaid", "partial"], invoices__due_date__lt=today)), D0, output_field=_MONEY),
        open_invoices=Count("invoices", filter=Q(invoices__status__in=["unpaid", "partial"])),
        invoice_count=Count("invoices"),
    )
    if only_owing:
        qs = qs.filter(outstanding__gt=0)
    elif not search:
        qs = qs.filter(invoice_count__gt=0)
    return list(qs.order_by("-outstanding", "name")[:limit])


def village_dues():
    """Outstanding invoice money grouped by village (what the owner asks: 'who owes us, where?')."""
    today = timezone.localdate()
    rows = (
        Invoice.objects.filter(status__in=["unpaid", "partial"])
        .values("farmer__village_id", "farmer__village__name")
        .annotate(
            outstanding=Sum(_OWED, output_field=_MONEY),
            overdue=Coalesce(Sum(_OWED, filter=Q(due_date__lt=today), output_field=_MONEY), D0, output_field=_MONEY),
            farmers=Count("farmer", distinct=True), invoices=Count("id"),
        )
        .order_by("-outstanding")
    )
    return [{"village_id": r["farmer__village_id"], "village": r["farmer__village__name"], "outstanding": r["outstanding"],
             "overdue": r["overdue"], "farmers": r["farmers"], "invoices": r["invoices"]} for r in rows]


def execution_basis(booking):
    """Recorded field basis when the field-operations module exists for this booking (meter readings, downtime...)."""
    ex = getattr(booking, "execution", None)
    if ex is None:
        return None
    out = {}
    for name in ("meter_start", "meter_end", "approved_hours", "downtime_hours", "measured_acres", "farmer_confirmed", "status"):
        value = getattr(ex, name, None)
        if value is not None:
            out[name] = float(value) if isinstance(value, Decimal) else (value if isinstance(value, (bool, int, float, str)) else str(value))
    return out or None


def invoice_job_row(inv):
    b = inv.booking
    hours = None
    if b.actual_start and b.actual_end:
        hours = (b.actual_end - b.actual_start).total_seconds() / 3600
    return {
        "invoice_id": inv.id, "invoice": inv.reference, "booking": b.reference, "service": b.service.name,
        "billing_unit": b.service.billing_unit, "date": b.actual_start or inv.created_at,
        "quantity": b.actual_quantity, "rate": b.agreed_rate, "hours_on_job": round(hours, 2) if hours is not None else None,
        "meter_start": b.meter_start, "meter_end": b.meter_end, "execution": execution_basis(b),
        "base_amount": inv.base_amount, "extra_charges": inv.extra_charges, "discount": inv.discount_amount,
        "tax_amount": inv.tax_amount, "credited": inv.credited_amount, "total": inv.total_amount,
        "paid": inv.amount_paid, "outstanding": inv.outstanding, "due_date": inv.due_date,
    }


def statement(farmer, date_from=None, date_to=None):
    """Consolidated statement: every job in the range with acres/hours, plus the ledger and closing balance."""
    led = ledger(farmer, date_from, date_to)
    invs = Invoice.objects.filter(farmer=farmer).select_related("booking__service").order_by("created_at")
    if date_from:
        invs = invs.filter(created_at__date__gte=date_from)
    if date_to:
        invs = invs.filter(created_at__date__lte=date_to)
    return {
        "farmer": {"id": farmer.id, "name": farmer.name, "phone": farmer.phone, "village": farmer.village.name},
        "business": {"name": "Dharti Agri Rentals", "place": "Indore, Madhya Pradesh"},
        "generated_at": timezone.now(), "date_from": date_from, "date_to": date_to,
        "jobs": [invoice_job_row(i) for i in invs],
        "ledger": led,
        "tax_note": "Agricultural machine hire for farming - no GST applied (default configuration). Per-invoice notes apply.",
        "upi_note": "UPI payments are recorded by staff from the farmer's UTR/reference; KrishiFlow does not process or verify them.",
    }


# ------------------------------------------------------------------ reminders (drafts only)
def _inr(value):
    n = int(money(value))
    s = str(abs(n))
    if len(s) > 3:
        head, tail = s[:-3], s[-3:]
        groups = []
        while len(head) > 2:
            groups.insert(0, head[-2:])
            head = head[:-2]
        if head:
            groups.insert(0, head)
        s = ",".join(groups + [tail])
    return f"Rs {s}"


def _short_date(d):
    return d.strftime("%d %b %Y") if d else ""


def wa_phone(phone):
    digits = "".join(c for c in (phone or "") if c.isdigit())
    if len(digits) == 10:
        digits = "91" + digits
    elif len(digits) == 11 and digits.startswith("0"):
        digits = "91" + digits[1:]
    return digits


def reminder_drafts(farmer):
    """English + Hindi reminder text built from the farmer's real balance and open jobs. A DRAFT: nothing is sent."""
    summary = farmer_summary(farmer)
    if summary["balance"] <= 0:
        raise BusinessError("This farmer has nothing outstanding, so there is nothing to remind about.", code="no_outstanding")
    today = timezone.localdate()
    invs = open_invoices(farmer)
    en_lines, hi_lines = [], []
    for inv in invs:
        qty = f"{inv.booking.actual_quantity.normalize():f} {inv.booking.service.billing_unit}" if inv.booking.actual_quantity else ""
        due = f", due {_short_date(inv.due_date)}" if inv.due_date else ""
        late = " (overdue)" if inv.due_date and inv.due_date < today else ""
        en_lines.append(f"- {inv.reference}: {inv.booking.service.name} {qty} - {_inr(inv.outstanding)}{due}{late}")
        due_hi = f", देय तिथि {_short_date(inv.due_date)}" if inv.due_date else ""
        late_hi = " (अवधि बीत चुकी)" if inv.due_date and inv.due_date < today else ""
        hi_lines.append(f"- {inv.reference}: {inv.booking.service.name} {qty} - {_inr(inv.outstanding)}{due_hi}{late_hi}")
    tool_en = tool_hi = ""
    if summary["tool_rental_balance"] > 0:
        tool_en = f"\nTool rental dues: {_inr(summary['tool_rental_balance'])}"
        tool_hi = f"\nऔज़ार किराया बकाया: {_inr(summary['tool_rental_balance'])}"
    total = _inr(summary["balance"])
    english = (
        f"Namaste {farmer.name}, a friendly reminder from Dharti Agri Rentals.\n"
        f"Your pending balance is {total}:\n" + "\n".join(en_lines) + tool_en +
        "\nYou can pay in cash or by UPI whenever convenient. Please tell us if you need a different date. Thank you!"
    )
    hindi = (
        f"नमस्ते {farmer.name} जी, धरती एग्री रेंटल्स की ओर से विनम्र याद दिलाना।\n"
        f"आपका बकाया {total} है:\n" + "\n".join(hi_lines) + tool_hi +
        "\nकृपया सुविधा अनुसार नकद या UPI से भुगतान करें। यदि दूसरी तारीख चाहिए तो हमें बताएं। धन्यवाद!"
    )
    phone = wa_phone(farmer.phone)
    return {
        "draft": True, "label": "Draft - not sent. KrishiFlow does not send messages; copy it or open WhatsApp yourself.",
        "balance": summary["balance"], "overdue_amount": summary["overdue_amount"], "phone": phone,
        "english": {"text": english, "wa_link": f"https://wa.me/{phone}?text={quote(english)}" if phone else None},
        "hindi": {"text": hindi, "wa_link": f"https://wa.me/{phone}?text={quote(hindi)}" if phone else None},
    }


def log_reminder_sent(farmer, *, language, text, user):
    """Staff say they sent it (call / WhatsApp). This only writes the log row."""
    balance = farmer_summary(farmer)["balance"]
    return ReminderLog.objects.create(
        farmer=farmer, language=language[:2], text=text, amount_outstanding=max(balance, D0), created_by=user,
    )
