"""
CRM business rules: land-unit conversion with snapshots, group rates and bookings, request conversion,
confirmation message drafts and the farmer profile. Views stay thin and call these functions.
"""
from datetime import date
from decimal import ROUND_HALF_UP, Decimal
from urllib.parse import quote

from django.conf import settings
from django.db import transaction
from django.db.models import Q, Sum
from rest_framework import status as http

from bookings import services as booking_services
from bookings.models import Booking, Service
from config.exceptions import BusinessError
from farmers.models import Farmer, LandUnit

from .models import BookingRequest, DistrictLandUnit, FarmField, FarmerGroup, GroupRate, RequestEvent

TWO = Decimal("0.01")
BAD = http.HTTP_400_BAD_REQUEST


def bad(message, code="validation_error", details=None):
    return BusinessError(message, code=code, status_code=BAD, details=details)


# ------------------------------------------------------------------ land conversion
def normalize_phone(raw):
    """Digits only, last 10 (India). '+91 98270-12345' -> '9827012345'."""
    digits = "".join(ch for ch in str(raw or "") if ch.isdigit())
    return digits[-10:] if len(digits) > 10 else digits


def resolve_acres_per_unit(unit, village=None):
    """Return (factor, source). A district override wins over the global LandUnit factor."""
    district = (getattr(village, "district", "") or "").strip()
    if district:
        override = DistrictLandUnit.objects.filter(unit=unit, district__iexact=district).first()
        if override:
            return override.acres_per_unit, f"{district} override"
    return unit.acres_per_unit, "default"


def to_acres(area, factor):
    return (Decimal(area) * Decimal(factor)).quantize(TWO, rounding=ROUND_HALF_UP)


def snapshot_field_area(*, area, unit, village):
    """The (factor, acres) pair stored on a field. Called at save time only, never again on factor edits."""
    factor, _ = resolve_acres_per_unit(unit, village)
    return factor, to_acres(area, factor)


def match_land_unit(text):
    """Map a caller's words ('bigha', 'Acres', 'hectare') to a LandUnit, or None."""
    t = (text or "").strip().lower()
    if not t:
        return None
    for unit in LandUnit.objects.all():
        if t in (unit.code.lower(), unit.name.lower(), unit.code.lower() + "s", unit.name.lower() + "s"):
            return unit
    return None


# ------------------------------------------------------------------ groups
def group_rate_for(group, service, on_date):
    """Latest agreed rate of the group for the service that covers on_date, or None."""
    return (
        GroupRate.objects.filter(group=group, service=service, valid_from__lte=on_date)
        .filter(Q(valid_to__isnull=True) | Q(valid_to__gte=on_date))
        .order_by("-valid_from", "-id").first()
    )


@transaction.atomic
def create_group_booking(*, group, service, requested_date, items, notes="", needed_by=None, preferred_time=None, allow_past=False):
    """
    One booking per member entry in `items` ([{farmer: Farmer, quantity: Decimal, field: FarmField|None}]).
    The group's agreed rate (if any, valid on requested_date) is copied onto each booking as agreed_rate,
    exactly like the normal price snapshot - later rate changes never touch these bookings.
    """
    if not group.is_active:
        raise bad("This group is not active.")
    if not items:
        raise bad("Add at least one farmer with a quantity.")
    member_ids = set(group.memberships.values_list("farmer_id", flat=True))
    seen = set()
    for it in items:
        fid = it["farmer"].pk
        if fid not in member_ids:
            raise bad(f"{it['farmer'].name} is not a member of {group.name}.", details={"farmer": fid})
        if fid in seen:
            raise bad(f"{it['farmer'].name} appears twice in the list.", details={"farmer": fid})
        seen.add(fid)
    rate = group_rate_for(group, service, requested_date)
    agreed = rate.unit_price if rate else None
    bookings = []
    for it in items:
        label = f"Group booking: {group.name}"
        bookings.append(booking_services.create_booking(
            farmer=it["farmer"], service=service, requested_date=requested_date, quantity=Decimal(it["quantity"]),
            notes=(f"{label}. {notes}" if notes else label), needed_by=needed_by, preferred_time=preferred_time,
            allow_past=allow_past, agreed_rate=agreed, field=it.get("field"),
        ))
    return bookings, rate


# ------------------------------------------------------------------ requests
def log_event(request, kind, *, actor=None, message="", from_status="", to_status=""):
    return RequestEvent.objects.create(request=request, kind=kind, actor=actor, message=message[:300],
                                       from_status=from_status, to_status=to_status)


def link_farmer_by_phone(phone):
    p = normalize_phone(phone)
    return Farmer.objects.filter(phone=p).first() if len(p) == 10 else None


@transaction.atomic
def create_request(*, actor, **data):
    data["phone"] = normalize_phone(data.get("phone"))
    if not data.get("farmer") and data["phone"]:
        data["farmer"] = link_farmer_by_phone(data["phone"])
    farmer = data.get("farmer")
    if farmer:
        data["village"] = data.get("village") or farmer.village
        data["caller_name"] = data.get("caller_name") or farmer.name
    req = BookingRequest.objects.create(created_by=actor, **data)
    log_event(req, "created", actor=actor, message=f"Logged via {req.get_source_display().lower()}", to_status=req.status)
    return req


@transaction.atomic
def change_status(req, new_status, *, actor=None, note=""):
    req = BookingRequest.objects.select_for_update().get(pk=req.pk)
    if new_status == BookingRequest.Status.CONVERTED:
        raise bad("Use the convert action to turn a request into a booking.", code="use_convert")
    if req.status == BookingRequest.Status.CONVERTED:
        raise BusinessError("This request is already converted to a booking.", code="already_converted")
    if new_status == req.status:
        return req
    old = req.status
    req.status = new_status
    req.save(update_fields=["status", "updated_at"])
    log_event(req, "status", actor=actor, message=note, from_status=old, to_status=new_status)
    return req


def _request_quantity_in_service_unit(req, service, quantity, village):
    """Quantity as the service bills it. Land words (bigha/hectare) convert to acres with the district-aware factor."""
    quantity = Decimal(quantity)
    if service.billing_unit == Service.Unit.ACRE:
        unit = match_land_unit(req.quantity_unit)
        if unit and unit.code != "acre":
            factor, _ = resolve_acres_per_unit(unit, village)
            return (quantity * factor).quantize(TWO, rounding=ROUND_HALF_UP)
    return quantity


def _farmer_for_request(req, override):
    if override.get("farmer"):
        return override["farmer"]
    if req.farmer_id:
        return req.farmer
    found = link_farmer_by_phone(req.phone)
    if found:
        return found
    phone = normalize_phone(req.phone)
    if len(phone) != 10 or not req.village_id:
        raise bad("To create a new farmer from this request it needs a 10-digit phone number and a village.", code="farmer_details_missing")
    acre = LandUnit.objects.filter(code="acre").first() or LandUnit.objects.first()
    if acre is None:
        raise bad("No land units are configured.")
    return Farmer.objects.create(name=req.caller_name or f"Caller {phone}", phone=phone, village=req.village,
                                 land_area=0, land_unit=acre, notes="Created from a request inbox entry.")


@transaction.atomic
def convert_request(req, *, actor=None, **override):
    """
    Turn a request into booking(s) without retyping. Overrides: service, quantity, requested_date, farmer, field, notes.
    A request converts once: a second call raises already_converted (409). Group requests use the group's agreed rate.
    """
    req = BookingRequest.objects.select_for_update().get(pk=req.pk)
    if req.status == BookingRequest.Status.CONVERTED or req.converted_booking_id or req.converted_booking_ids:
        raise BusinessError("This request has already been converted to a booking.", code="already_converted",
                            details={"booking_ids": req.converted_booking_ids})
    service = override.get("service") or req.service
    if not service:
        raise bad("Choose the service to book.", code="service_missing")
    requested_date = override.get("requested_date") or req.required_date
    if not requested_date:
        raise bad("Choose the date the farmer needs the work.", code="date_missing")
    notes = override.get("notes") or req.notes
    source_note = f"From request #{req.pk} ({req.get_source_display().lower()})"
    notes = f"{source_note}. {notes}" if notes else source_note
    field = override.get("field") or req.field

    if req.group_id:
        items = []
        for it in req.group_items:
            farmer = Farmer.objects.filter(pk=it.get("farmer")).first()
            if not farmer:
                raise bad("A farmer in this group request no longer exists.")
            items.append({"farmer": farmer, "quantity": _request_quantity_in_service_unit(req, service, it["quantity"], farmer.village)})
        bookings, rate = create_group_booking(group=req.group, service=service, requested_date=requested_date, items=items, notes=notes)
    else:
        farmer = _farmer_for_request(req, override)
        quantity = override.get("quantity") or req.quantity
        if not quantity:
            raise bad("Enter the quantity (hours, acres or days).", code="quantity_missing")
        if override.get("quantity") is None:
            quantity = _request_quantity_in_service_unit(req, service, quantity, farmer.village)
        bookings = [booking_services.create_booking(farmer=farmer, service=service, requested_date=requested_date,
                                                    quantity=quantity, notes=notes, field=field)]
        if not req.farmer_id:
            req.farmer = farmer
    old = req.status
    req.status = BookingRequest.Status.CONVERTED
    req.converted_booking = bookings[0]
    req.converted_booking_ids = [b.pk for b in bookings]
    req.save()
    refs = ", ".join(b.reference for b in bookings)
    log_event(req, "converted", actor=actor, message=f"Converted to {refs}", from_status=old, to_status=req.status)
    return req, bookings


# ------------------------------------------------------------------ confirmation message (draft only)
HI_MONTHS = ["जनवरी", "फ़रवरी", "मार्च", "अप्रैल", "मई", "जून", "जुलाई", "अगस्त", "सितंबर", "अक्टूबर", "नवंबर", "दिसंबर"]
EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]


def _fmt_date(d, lang):
    return f"{d.day} {(HI_MONTHS if lang == 'hi' else EN_MONTHS)[d.month - 1]} {d.year}"


def _fmt_money(value):
    n = Decimal(value).quantize(TWO)
    whole, frac = f"{n:.2f}".split(".")
    head, tail = whole[:-3], whole[-3:]
    if head:
        parts = []
        while len(head) > 2:
            parts.insert(0, head[-2:])
            head = head[:-2]
        if head:
            parts.insert(0, head)
        whole = ",".join(parts) + "," + tail
    return f"₹{whole}" if frac == "00" else f"₹{whole}.{frac}"


def whatsapp_url(phone, text):
    p = normalize_phone(phone)
    return f"https://wa.me/91{p}?text={quote(text)}" if len(p) == 10 else None


def render_confirmation(booking, lang="en"):
    """Draft text rendered from the real booking row. NOTHING is sent: staff copy it or open WhatsApp themselves."""
    lang = "hi" if lang == "hi" else "en"
    business = getattr(settings, "BUSINESS_NAME", "Dharti Agri Rentals")
    if booking.scheduled_start:
        from django.utils import timezone
        when = timezone.localtime(booking.scheduled_start)
        day, scheduled = when.date(), True
        clock = when.strftime("%H:%M")
    else:
        day, scheduled, clock = booking.requested_date, False, ""
    service = booking.service.name
    amount = _fmt_money(booking.estimated_amount)
    if lang == "hi":
        when_line = (f"निर्धारित तारीख: {_fmt_date(day, lang)}, {clock} बजे" if scheduled
                     else f"माँगी गई तारीख: {_fmt_date(day, lang)} (समय तय होने पर बताया जाएगा)")
        text = (f"नमस्ते {booking.farmer.name} जी,\nआपकी बुकिंग दर्ज हो गई है।\n"
                f"बुकिंग नंबर: {booking.reference}\nसेवा: {service}\n{when_line}\n"
                f"अनुमानित खर्च: {amount}\nधन्यवाद, {business}")
    else:
        when_line = (f"Scheduled: {_fmt_date(day, lang)}, {clock}" if scheduled
                     else f"Requested date: {_fmt_date(day, lang)} (exact time will be confirmed)")
        text = (f"Hello {booking.farmer.name},\nyour booking is confirmed.\n"
                f"Booking ref: {booking.reference}\nService: {service}\n{when_line}\n"
                f"Estimated cost: {amount}\nThank you, {business}")
    return {"booking": booking.pk, "reference": booking.reference, "language": lang, "text": text,
            "phone": normalize_phone(booking.farmer.phone), "whatsapp_url": whatsapp_url(booking.farmer.phone, text),
            "sent": False, "label": "Draft - not sent"}


# ------------------------------------------------------------------ farmer profile
def farmer_profile(farmer):
    from finance.models import Invoice, Payment

    fields = list(FarmField.objects.filter(farmer=farmer).select_related("village", "original_unit").prefetch_related("crop_history"))
    bookings = list(Booking.objects.filter(farmer=farmer).select_related("service", "field", "invoice").order_by("-created_at")[:100])
    invoices = list(Invoice.objects.filter(farmer=farmer).select_related("booking"))
    payments = list(Payment.objects.filter(invoice__farmer=farmer).select_related("invoice").order_by("-paid_at")[:100])
    requests = list(BookingRequest.objects.filter(farmer=farmer).select_related("service")[:50])
    groups = list(farmer.group_memberships.select_related("group__village"))

    total_invoiced = sum((i.total_amount for i in invoices), Decimal("0"))
    total_paid = sum((i.amount_paid for i in invoices), Decimal("0"))
    unpaid = [i for i in invoices if i.total_amount > i.amount_paid]
    dues = {
        "total_invoiced": total_invoiced, "total_paid": total_paid, "outstanding": total_invoiced - total_paid,
        "unpaid_invoices": len(unpaid),
        "oldest_unpaid_since": min((i.created_at for i in unpaid), default=None),
    }

    timeline = []
    for b in bookings:
        timeline.append({"type": "booking", "at": b.created_at, "title": f"Booked {b.service.name}",
                         "detail": f"{b.reference} - {b.get_status_display()} - {_fmt_money(b.estimated_amount)}", "link": "/bookings"})
    for p in payments:
        timeline.append({"type": "payment", "at": p.paid_at, "title": f"Paid {_fmt_money(p.amount)} by {p.get_method_display()}",
                         "detail": p.invoice.reference, "link": "/billing"})
    for r in requests:
        timeline.append({"type": "request", "at": r.created_at, "title": f"Request via {r.get_source_display().lower()}",
                         "detail": f"{r.service.name + ' - ' if r.service else ''}{r.get_status_display()}", "link": "/inbox"})
    for m in groups:
        timeline.append({"type": "group", "at": date_to_dt(m.joined_at), "title": f"Joined group {m.group.name}",
                         "detail": m.group.village.name, "link": None})
    for f in fields:
        timeline.append({"type": "field", "at": f.created_at, "title": f"Field added: {f.name}",
                         "detail": f"{f.declared_acres} acres - {f.crop or 'crop not set'}", "link": f"/map?field={f.pk}"})
    timeline.sort(key=lambda x: x["at"], reverse=True)

    return {
        "farmer": {"id": farmer.pk, "name": farmer.name, "phone": farmer.phone, "email": farmer.email,
                   "village": farmer.village_id, "village_name": farmer.village.name, "address": farmer.address,
                   "land_area": farmer.land_area, "land_unit_code": farmer.land_unit.code, "area_acres": farmer.area_acres,
                   "is_active": farmer.is_active, "created_at": farmer.created_at, "notes": farmer.notes},
        "fields": [{
            "id": f.pk, "name": f.name, "village_name": f.village.name, "crop": f.crop, "original_area": f.original_area,
            "original_unit": f.original_unit.code, "conversion_factor_used": f.conversion_factor_used,
            "declared_acres": f.declared_acres, "mapped_acres": f.mapped_acres, "has_geometry": bool(f.geometry),
            "crop_history": [{"crop": c.crop, "season": c.season, "year": c.year} for c in f.crop_history.all()[:6]],
        } for f in fields],
        "totals": {"fields": len(fields), "declared_acres": sum((f.declared_acres for f in fields), Decimal("0")),
                   "bookings": len(bookings), "completed": sum(1 for b in bookings if b.status == "completed")},
        "bookings": [{"id": b.pk, "reference": b.reference, "service_name": b.service.name, "status": b.status,
                      "requested_date": b.requested_date, "quantity": b.quantity, "billing_unit": b.service.billing_unit,
                      "agreed_rate": b.agreed_rate, "estimated_amount": b.estimated_amount, "field_name": b.field.name if b.field else None,
                      "invoice": ({"reference": b.invoice.reference, "total_amount": b.invoice.total_amount,
                                   "amount_paid": b.invoice.amount_paid, "status": b.invoice.status} if hasattr(b, "invoice") else None)}
                     for b in bookings],
        "payments": [{"id": p.pk, "amount": p.amount, "method": p.method, "paid_at": p.paid_at, "invoice": p.invoice.reference,
                      "reference": p.reference} for p in payments],
        "dues": dues,
        "groups": [{"id": m.group_id, "name": m.group.name, "is_representative": m.group.representative_id == farmer.pk} for m in groups],
        "requests": [{"id": r.pk, "source": r.source, "status": r.status, "created_at": r.created_at,
                      "service_name": r.service.name if r.service else None} for r in requests],
        "timeline": timeline[:80],
    }


def date_to_dt(d):
    from datetime import datetime, time
    from django.utils import timezone
    return timezone.make_aware(datetime.combine(d, time.min)) if isinstance(d, date) else d
