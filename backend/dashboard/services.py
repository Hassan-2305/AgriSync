"""Every number on the dashboard comes from a query here - nothing is hardcoded."""
from datetime import datetime, time, timedelta
from decimal import Decimal

from django.db.models import Count, DecimalField, F, Sum
from django.db.models.functions import Coalesce, TruncDate
from django.utils import timezone

from bookings.models import Booking
from equipment.models import Category, Equipment
from farmers.models import Farmer
from finance.models import Invoice
from scheduling.models import Reservation

SERVICE_DUE_WARNING_HOURS = Decimal("25")


def build_dashboard(rng=None, include_money=True):
    now = timezone.now()
    today = timezone.localdate()
    day_start = timezone.make_aware(datetime.combine(today, time.min))
    day_end = day_start + timedelta(days=1)

    # ---- counts -------------------------------------------------------------
    status_counts = dict(Booking.objects.values_list("status").annotate(c=Count("id")))
    equipment_total = Equipment.objects.count()
    in_use_ids = set(
        Reservation.objects.filter(equipment__isnull=False, start__lte=now, end__gt=now).values_list("equipment_id", flat=True)
    )
    available_ids = set(Equipment.objects.filter(status=Equipment.Status.AVAILABLE).values_list("id", flat=True))

    # ---- money (invoiced = billed; collected = cash actually received) -----------
    money = DecimalField(max_digits=14, decimal_places=2)
    sums = Invoice.objects.aggregate(
        invoiced=Coalesce(Sum("total_amount"), Decimal("0"), output_field=money),
        collected=Coalesce(Sum("amount_paid"), Decimal("0"), output_field=money),
    )

    # ---- booking activity, last 14 days -----------------------------------------
    first_day = today - timedelta(days=13)
    created = dict(
        Booking.objects.filter(created_at__date__gte=first_day).annotate(d=TruncDate("created_at"))
        .values_list("d").annotate(c=Count("id"))
    )
    completed = dict(
        Booking.objects.filter(completed_at__date__gte=first_day).annotate(d=TruncDate("completed_at"))
        .values_list("d").annotate(c=Count("id"))
    )
    activity = [
        {"date": (first_day + timedelta(days=i)).isoformat(),
         "created": created.get(first_day + timedelta(days=i), 0),
         "completed": completed.get(first_day + timedelta(days=i), 0)}
        for i in range(14)
    ]

    # ---- fleet breakdown per category ---------------------------------------------
    category_labels = dict(Category.choices)
    breakdown = []
    for category, label in category_labels.items():
        items = list(Equipment.objects.filter(category=category).values_list("id", "status"))
        breakdown.append({
            "category": category, "label": label, "total": len(items),
            "in_use": sum(1 for i, s in items if s == "available" and i in in_use_ids),
            "available": sum(1 for i, s in items if s == "available" and i not in in_use_ids),
            "maintenance": sum(1 for _, s in items if s == "maintenance"),
            "out_of_service": sum(1 for _, s in items if s == "out_of_service"),
        })

    # ---- today's dispatch --------------------------------------------------------
    todays = {}
    for r in (Reservation.objects.filter(start__lt=day_end, end__gt=day_start)
              .select_related("booking__farmer__village", "booking__service", "equipment", "operator").order_by("start")):
        row = todays.setdefault(r.booking_id, {
            "booking": r.booking_id, "reference": r.booking.reference, "farmer_name": r.booking.farmer.name,
            "village_name": r.booking.farmer.village.name, "service_name": r.booking.service.name,
            "status": r.booking.status, "start": r.start, "end": r.end, "equipment": [], "operator": None,
        })
        if r.equipment_id:
            row["equipment"].append(r.equipment.code)
        else:
            row["operator"] = r.operator.name

    recent = (Booking.objects.select_related("farmer__village", "service").order_by("-created_at")[:8])

    return {
        "generated_at": now,
        "totals": {
            "farmers": Farmer.objects.filter(is_active=True).count(),
            "fleet": equipment_total,
            "equipment_available": len(available_ids - in_use_ids),  # available status AND not on a job right now
            "equipment_in_use": len(available_ids & in_use_ids),
            "pending": status_counts.get("pending", 0),
            "scheduled": status_counts.get("scheduled", 0),
            "in_progress": status_counts.get("in_progress", 0),
            "completed": status_counts.get("completed", 0),
            "cancelled": status_counts.get("cancelled", 0),
        },
        "finance": {**sums, "outstanding": sums["invoiced"] - sums["collected"]},
        "activity": activity,
        "equipment_breakdown": breakdown,
        "today_schedule": list(todays.values()),
        "recent_bookings": [
            {"id": b.id, "reference": b.reference, "farmer_name": b.farmer.name, "village_name": b.farmer.village.name,
             "service_name": b.service.name, "status": b.status, "requested_date": b.requested_date,
             "estimated_amount": b.estimated_amount, "created_at": b.created_at}
            for b in recent
        ],
        "alerts": build_alerts(now),
        **_range_block(rng, include_money),
    }


def _range_block(rng, include_money):
    """Additive V2 block: date-range KPIs. Everything above stays exactly as before (existing components read it)."""
    from analytics.ranges import resolve_range
    from .kpis import build_kpis
    rng = rng or resolve_range("month")
    kpis = build_kpis(rng, include_money)
    return {"range": rng.as_dict(), "kpis": kpis, "warnings": kpis["warnings"]}


def build_alerts(now):
    alerts = []
    for e in Equipment.objects.exclude(status=Equipment.Status.AVAILABLE):
        alerts.append({"level": "danger" if e.status == "out_of_service" else "warning", "kind": "equipment",
                       "title": f"{e.code} is {e.get_status_display().lower()}", "detail": e.name})
    for e in Equipment.objects.filter(status=Equipment.Status.AVAILABLE, engine_hours__isnull=False, next_service_hours__isnull=False):
        left = e.next_service_hours - e.engine_hours
        if left <= SERVICE_DUE_WARNING_HOURS:
            text = f"service overdue by {abs(left)} h" if left < 0 else f"service due in {left} h"
            alerts.append({"level": "danger" if left < 0 else "warning", "kind": "service",
                           "title": f"{e.code}: {text}", "detail": f"{e.name} - {e.engine_hours} h on the meter"})
    blocked = (Reservation.objects.filter(equipment__isnull=False, end__gt=now)
               .exclude(equipment__status=Equipment.Status.AVAILABLE).values("booking").distinct().count())
    if blocked:
        alerts.append({"level": "danger", "kind": "conflict", "title": f"{blocked} upcoming job(s) sit on unavailable machines",
                       "detail": "Cancel and re-schedule them from the Scheduling page."})
    pending = Booking.objects.filter(status=Booking.Status.PENDING)
    pending_count = pending.count()
    if pending_count:
        oldest = pending.order_by("created_at").first()
        waiting_days = (now - oldest.created_at).days
        alerts.append({"level": "info", "kind": "queue", "title": f"{pending_count} booking(s) waiting for allocation",
                       "detail": f"Oldest request ({oldest.reference}) has waited {waiting_days} day(s)."})
    overdue = Invoice.objects.exclude(status=Invoice.Status.PAID).filter(created_at__lt=now - timedelta(days=7))
    overdue_total = overdue.aggregate(t=Sum(F("total_amount") - F("amount_paid")))["t"]
    if overdue_total:
        alerts.append({"level": "warning", "kind": "dues", "title": f"₹{overdue_total:,.0f} overdue by more than 7 days",
                       "detail": f"{overdue.count()} invoice(s) still unpaid."})
    return alerts
