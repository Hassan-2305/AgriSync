"""Synthetic demo data for tool rentals (all names/phones come from seed_demo; nothing here is real). Safe to run twice."""
from datetime import timedelta
from decimal import Decimal as D

from django.core.management.base import BaseCommand, CommandError
from django.utils import timezone

from farmers.models import Farmer
from toolrental import services
from toolrental.models import ToolPolicy, ToolRental, ToolUnit

UNITS = [
    ("SPR-01", "sprayer", "Battery sprayer 16L", 2500), ("SPR-02", "sprayer", "Battery sprayer 16L", 2500),
    ("SPR-03", "sprayer", "Battery sprayer 16L", 2500), ("SPR-04", "sprayer", "Battery sprayer 20L", 3000),
    ("SPR-05", "sprayer", "Battery sprayer 16L", 2500), ("SPR-06", "sprayer", "Battery sprayer 16L", 2500),
    ("SPR-07", "sprayer", "Battery sprayer 20L", 3000),
    ("PMP-01", "pump", "Water pump 2HP", 6500), ("PMP-02", "pump", "Water pump 3HP", 8500), ("PMP-03", "pump", "Water pump 2HP", 6500),
    ("OTH-01", "other", "Brush cutter", 9000), ("OTH-02", "other", "Power weeder", 12000),
]


class Command(BaseCommand):
    help = "Create ~12 synthetic tool units and a realistic set of rentals (run seed_demo first)."

    def handle(self, *args, **opts):
        farmers = list(Farmer.objects.filter(is_active=True).select_related("village").order_by("id")[:12])
        if not farmers:
            raise CommandError("No farmers found: run `manage.py seed_demo` first.")
        ToolPolicy.get()
        from django.contrib.auth import get_user_model
        user = get_user_model().objects.filter(role="manager").first()
        units = {}
        for code, kind, name, value in UNITS:
            units[code], _ = ToolUnit.objects.get_or_create(code=code, defaults=dict(kind=kind, name=name, replacement_value=D(value)))

        now = timezone.now()
        today = timezone.localdate()
        at = lambda days_ago, h=9: timezone.make_aware(
            timezone.datetime.combine(today - timedelta(days=days_ago), timezone.datetime.min.time().replace(hour=h)))

        def out(i, code, checkout_days_ago, expected_days_from_now, **kw):
            tool = units[code]
            if tool.rentals.exists():
                return None
            r = services.checkout_tool(tool_id=tool.pk, farmer=farmers[i % len(farmers)], expected_return_date=today + timedelta(days=expected_days_from_now),
                                       user=user, deposit_collected=True, deposit_method=kw.get("method", "cash"),
                                       now=at(checkout_days_ago), **{k: v for k, v in kw.items() if k != "method"})
            return r

        # Five tools out and on time
        out(0, "SPR-01", 0, 2); out(1, "SPR-02", 1, 1); out(2, "SPR-03", 0, 1)
        out(3, "PMP-01", 2, 3, method="upi"); out(4, "OTH-01", 1, 2)
        # Two overdue: one a few days late, one a week late and not answering
        out(5, "SPR-04", 5, -3)
        r = out(6, "PMP-02", 12, -7)
        if r:
            services.mark_unreachable(r.pk, "Phone switched off for 3 days; neighbour says he left for the mandi.")
        # One returned late (3 days) with a cracked tank, settled, part of the balance already paid
        tool = units["SPR-05"]
        if not tool.rentals.exists():
            r = services.checkout_tool(tool_id=tool.pk, farmer=farmers[7 % len(farmers)], expected_return_date=today - timedelta(days=18), user=user,
                                       deposit_collected=True, deposit_method="cash", now=at(18), initial_notes="Tank intact, battery 90%")
            back = at(15, 8)
            services.return_tool(r.pk, user=user, return_condition="damaged", damage_description="Cracked tank, leaks at the seam",
                                 return_notes="Returned 3 days late", returned_at=back, now=now)
            services.settle_rental(r.pk, user=user, damage_amount=D("400"), now=now)
            services.record_payment(r.pk, D("200"), "upi", "DEMO-UPI-001")
        # One under repair
        ToolUnit.objects.filter(code="SPR-06").update(status="under_repair", condition_notes="Pump diaphragm worn; waiting for spare")
        self.stdout.write(self.style.SUCCESS(f"Tool rentals seeded: {ToolUnit.objects.count()} units, {ToolRental.objects.count()} rentals (synthetic demo data)."))
