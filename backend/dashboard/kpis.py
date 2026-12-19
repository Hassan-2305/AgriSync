"""Date-range KPIs for the owner's command centre. Each section is optional: a failure in one (missing table, bad row in another
app) drops only that section and is named in `warnings`; the dashboard itself never returns 500 because of it."""
from datetime import timedelta
from decimal import Decimal

from django.db.models import Count, DecimalField, ExpressionWrapper, F, Q, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone

from analytics.common import ZERO, D, money, pct, safe_section
from analytics.profitability import utilisation_by_machine
from bookings.models import Booking
from equipment.models import Equipment
from farmers.models import Farmer
from finance.models import Invoice, Payment
from scheduling.models import Reservation

EMI_DAYS = 30
ATTENTION_STATUSES = ("service_due", "service_overdue", "breakdown", "under_repair", "out_of_service")
ATTENTION_TEXT = {
    "service_due": "Service due now", "service_overdue": "Service overdue", "breakdown": "Broken down",
    "under_repair": "Under repair / maintenance", "out_of_service": "Out of service",
}
MONEY = DecimalField(max_digits=14, decimal_places=2)


def _sum(qs, field):
    return D(qs.aggregate(t=Coalesce(Sum(field), ZERO, output_field=MONEY))["t"])


def build_kpis(rng, include_money=True):
    warnings = []
    now = timezone.now()
    today = timezone.localdate()
    out = {"range": rng.as_dict()}

    def farmers():
        return {"total": Farmer.objects.count(), "is_active": Farmer.objects.filter(is_active=True).count(),
                "active_in_range": Booking.objects.filter(created_at__gte=rng.start_dt, created_at__lt=rng.end_dt).values("farmer").distinct().count()}
    out["farmers"] = safe_section("farmers", farmers, None, warnings)

    def equipment():
        in_use = set(Reservation.objects.filter(equipment__isnull=False, start__lte=now, end__gt=now).values_list("equipment_id", flat=True))
        avail = set(Equipment.objects.filter(status=Equipment.Status.AVAILABLE).values_list("id", flat=True))
        return {"total": Equipment.objects.count(), "available_now": len(avail - in_use), "in_use_now": len(avail & in_use)}
    out["equipment"] = safe_section("equipment", equipment, None, warnings)

    def jobs():
        base = Booking.objects
        return {"active_now": base.filter(status=Booking.Status.IN_PROGRESS).count(),
                "pending_now": base.filter(status=Booking.Status.PENDING).count(),
                "pending_in_range": base.filter(status=Booking.Status.PENDING, created_at__gte=rng.start_dt, created_at__lt=rng.end_dt).count(),
                "completed_in_range": base.filter(status=Booking.Status.COMPLETED, completed_at__gte=rng.start_dt, completed_at__lt=rng.end_dt).count(),
                "created_in_range": base.filter(created_at__gte=rng.start_dt, created_at__lt=rng.end_dt).count()}
    out["jobs"] = safe_section("jobs", jobs, None, warnings)

    def utilisation():
        u = utilisation_by_machine(rng, today)[None]
        return {"pct": u["utilisation_pct"], "reserved_hours": u["reserved_hours"], "available_hours": u["available_hours"],
                "basis": "reserved hours inside the 06:00-18:00 window / available hours, days elapsed in range"}
    out["utilisation"] = safe_section("utilisation", utilisation, None, warnings)

    def attention():
        from fleet.services import hours_overdue, maintenance_status
        rows = []
        for e in Equipment.objects.all():
            st = maintenance_status(e)
            if st in ATTENTION_STATUSES:
                text = ATTENTION_TEXT[st] + (f" by {hours_overdue(e):.0f} h" if st == "service_overdue" else "")
                rows.append({"id": e.id, "code": e.code, "name": e.name, "state": st, "reason": text})
        rank = {s: i for i, s in enumerate(("breakdown", "service_overdue", "under_repair", "out_of_service", "service_due"))}
        rows.sort(key=lambda r: rank[r["state"]])
        return {"count": len(rows), "items": rows[:8]}
    out["attention"] = safe_section("equipment_attention", attention, None, warnings)

    if include_money:
        out["money"] = {}
        m = out["money"]
        m["invoiced"] = safe_section("invoiced", lambda: money(_sum(Invoice.objects.filter(created_at__gte=rng.start_dt, created_at__lt=rng.end_dt), "total_amount")), None, warnings)
        m["collected"] = safe_section("collected", lambda: money(_sum(Payment.objects.filter(paid_at__gte=rng.start_dt, paid_at__lt=rng.end_dt), "amount")), None, warnings)
        owed = ExpressionWrapper(F("total_amount") - F("amount_paid"), output_field=MONEY)
        m["outstanding_total"] = safe_section("outstanding", lambda: money(_sum(Invoice.objects.exclude(status="paid"), owed)), None, warnings)
        m["outstanding_from_range"] = safe_section("outstanding_range", lambda: money(_sum(
            Invoice.objects.exclude(status="paid").filter(created_at__gte=rng.start_dt, created_at__lt=rng.end_dt), owed)), None, warnings)

        def fuel():
            from fieldwork.models import FuelLog
            return money(_sum(FuelLog.objects.filter(filled_at__gte=rng.start_dt, filled_at__lt=rng.end_dt), "total_cost"))
        m["fuel_cost"] = safe_section("fuel", fuel, None, warnings)

        def maint():
            from fleet.models import MaintenanceOrder
            return money(_sum(MaintenanceOrder.objects.filter(status="completed", completed_at__gte=rng.start_dt, completed_at__lt=rng.end_dt), "actual_cost"))
        m["maintenance_cost"] = safe_section("maintenance", maint, None, warnings)

        def wages():
            from finance.models import WageEntry
            return money(_sum(WageEntry.objects.filter(work_date__gte=rng.start, work_date__lte=rng.end), "amount"))
        m["operator_wages"] = safe_section("wages", wages, None, warnings)

        def emi():
            from finance.models import EmiPayment
            open_ = EmiPayment.objects.exclude(status="paid")
            up = open_.filter(due_date__gte=today, due_date__lte=today + timedelta(days=EMI_DAYS))
            od = open_.filter(due_date__lt=today)
            return {"days": EMI_DAYS, "upcoming_total": money(_sum(up, "amount")), "upcoming_count": up.count(),
                    "overdue_total": money(_sum(od, "amount")), "overdue_count": od.count()}
        m["emi"] = safe_section("emi", emi, None, warnings)
        costs = [m[k] for k in ("fuel_cost", "maintenance_cost", "operator_wages") if m[k] is not None]
        m["operating_costs"] = money(sum(costs, ZERO)) if costs else None
        m["notes"] = ["Invoiced = bills raised in the range. Collected = cash/UPI payments recorded in the range (not the same thing).",
                      "Outstanding is today's unpaid balance; EMI looks 30 days ahead from today, whatever the range."]
    else:
        out["money"] = None
    out["warnings"] = warnings
    return out
