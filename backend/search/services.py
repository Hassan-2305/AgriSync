"""
Global search. One function per entity, each returning {id, title, subtitle, link}. Role rules live HERE (not in the UI):

  manager  -> farmers, bookings, equipment, operators, tools, tool rentals, invoices, villages, requests
  operator -> ONLY their own assigned jobs (bookings), equipment, tool units, villages.
              No farmers, invoices, payments, requests, rentals (deposits) or colleagues' details.

Plain case-insensitive substring matching (icontains) on indexed-size tables; there is no ranking model - exact
code/reference matches are simply listed first.
"""
from django.db.models import Case, IntegerField, Q, Value, When

from bookings.models import Booking
from crm.models import BookingRequest
from equipment.models import Equipment, Operator
from farmers.models import Farmer, Village
from finance.models import Invoice
from toolrental.models import ToolRental, ToolUnit

MIN_CHARS = 2

GROUP_LABELS = {
    "farmers": "Farmers", "bookings": "Bookings", "equipment": "Equipment", "operators": "Operators",
    "tools": "Tool units", "rentals": "Tool rentals", "invoices": "Invoices", "villages": "Villages", "requests": "Requests",
}


def _exact_first(qs, q, *fields):
    """Rows whose field equals the query (case-insensitive) sort first."""
    cond = Q()
    for f in fields:
        cond |= Q(**{f"{f}__iexact": q})
    return qs.annotate(_rank=Case(When(cond, then=Value(0)), default=Value(1), output_field=IntegerField())).order_by("_rank")


def _farmers(q, limit, user):
    qs = Farmer.objects.select_related("village").filter(Q(name__icontains=q) | Q(phone__icontains=q))
    qs = _exact_first(qs, q, "phone", "name").order_by("_rank", "name")[:limit]
    return [{"id": f.id, "title": f.name, "subtitle": f"{f.village.name} - {f.phone}" + ("" if f.is_active else " - inactive"),
             "link": f"/farmers/{f.id}"} for f in qs]


def _bookings(q, limit, user):
    qs = Booking.objects.select_related("farmer", "service")
    if user.role != "manager":
        from fieldwork.services import jobs_for_operator

        op = getattr(user, "operator_profile", None)
        if op is None:
            return []
        qs = qs.filter(pk__in=jobs_for_operator(op).values("pk"))
        cond = Q(reference__icontains=q)
    else:
        cond = Q(reference__icontains=q) | Q(farmer__name__icontains=q)
    qs = _exact_first(qs.filter(cond), q, "reference").order_by("_rank", "-created_at")[:limit]
    out = []
    for b in qs:
        sub = f"{b.service.name} - {b.get_status_display()}"
        if user.role == "manager":
            sub = f"{b.farmer.name} - {sub}"
        out.append({"id": b.id, "title": b.reference, "subtitle": sub, "link": f"/bookings?booking={b.id}"})
    return out


def _equipment(q, limit, user):
    qs = Equipment.objects.filter(Q(code__icontains=q) | Q(name__icontains=q) | Q(brand_model__icontains=q))
    qs = _exact_first(qs, q, "code").order_by("_rank", "code")[:limit]
    return [{"id": e.id, "title": f"{e.code} {e.name}", "subtitle": f"{e.get_category_display()} - {e.get_status_display()}",
             "link": f"/equipment?machine={e.id}"} for e in qs]


def _operators(q, limit, user):
    qs = Operator.objects.filter(Q(name__icontains=q) | Q(phone__icontains=q)).order_by("name")[:limit]
    return [{"id": o.id, "title": o.name, "subtitle": ("Active" if o.is_active else "Inactive") + (f" - {o.phone}" if o.phone else ""),
             "link": f"/operators?operator={o.id}"} for o in qs]


def _tools(q, limit, user):
    qs = ToolUnit.objects.filter(Q(code__icontains=q) | Q(name__icontains=q))
    qs = _exact_first(qs, q, "code").order_by("_rank", "code")[:limit]
    return [{"id": t.id, "title": f"{t.code} {t.name}", "subtitle": t.get_status_display(), "link": "/tools"} for t in qs]


def _rentals(q, limit, user):
    qs = ToolRental.objects.select_related("tool", "farmer").filter(
        Q(tool__code__icontains=q) | Q(farmer__name__icontains=q) | Q(farmer__phone__icontains=q))
    qs = qs.order_by("-checkout_at")[:limit]
    return [{"id": r.id, "title": f"{r.tool.code} -> {r.farmer.name}", "subtitle": r.get_status_display(), "link": "/tools"} for r in qs]


def _invoices(q, limit, user):
    qs = Invoice.objects.select_related("farmer").filter(Q(reference__icontains=q) | Q(farmer__name__icontains=q))
    qs = _exact_first(qs, q, "reference").order_by("_rank", "-created_at")[:limit]
    return [{"id": i.id, "title": i.reference, "subtitle": f"{i.farmer.name} - {i.get_status_display()}", "link": f"/billing?invoice={i.id}"} for i in qs]


def _villages(q, limit, user):
    qs = Village.objects.filter(name__icontains=q).order_by("name")[:limit]
    return [{"id": v.id, "title": v.name, "subtitle": f"{v.distance_km} km from depot", "link": f"/farmers?village={v.id}"} for v in qs]


def _requests(q, limit, user):
    cond = Q(caller_name__icontains=q) | Q(phone__icontains=q) | Q(farmer__name__icontains=q)
    if q.lstrip("#").isdigit():
        cond |= Q(pk=int(q.lstrip("#")))
    qs = BookingRequest.objects.select_related("farmer", "village").filter(cond)[:limit]
    return [{"id": r.id, "title": f"Request #{r.id} - {r.farmer.name if r.farmer_id else (r.caller_name or r.phone or 'unknown caller')}",
             "subtitle": f"{r.get_source_display()} - {r.get_status_display()}", "link": "/inbox"} for r in qs]


# (group, function, manager_only)
GROUPS = [
    ("farmers", _farmers, True), ("bookings", _bookings, False), ("equipment", _equipment, False),
    ("operators", _operators, True), ("tools", _tools, False), ("rentals", _rentals, True),
    ("invoices", _invoices, True), ("villages", _villages, False), ("requests", _requests, True),
]


def search(user, q, limit=5):
    q = (q or "").strip()
    if len(q) < MIN_CHARS:
        return {"query": q, "total": 0, "groups": [], "hint": f"Type at least {MIN_CHARS} characters."}
    groups, total = [], 0
    for key, fn, manager_only in GROUPS:
        if manager_only and user.role != "manager":
            continue
        items = fn(q, limit, user)
        if items:
            groups.append({"key": key, "label": GROUP_LABELS[key], "items": items})
            total += len(items)
    return {"query": q, "total": total, "groups": groups}
