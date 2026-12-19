"""
Synthetic demo data for fleet health (idempotent, safe to run twice; run seed_demo first).
All figures are invented for demonstration. Creates NO open breakdown incident: the simulator / a manager makes those live.
"""
from datetime import timedelta
from decimal import Decimal as D

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from equipment.models import Equipment
from fleet import services
from fleet.models import BreakdownIncident, MaintenanceOrder, MaintenanceOrderPart, SparePart, StockMovement

# (name, sku, unit_cost, stock, min_stock, supplier, compatible codes/prefixes)
PARTS = [
    ("Engine oil filter", "TR-OF-01", 380, 14, 4, "Malwa Agro Spares, Indore", ["TR-"]),
    ("Fuel filter", "TR-FF-02", 450, 9, 4, "Malwa Agro Spares, Indore", ["TR-", "HC-"]),
    ("Air filter element", "TR-AF-03", 620, 7, 3, "Malwa Agro Spares, Indore", ["TR-"]),
    ("Hydraulic hose 1/2 in", "TR-HH-04", 780, 6, 3, "Bhopal Hydraulics", ["TR-"]),
    ("Hydraulic lift cylinder seal kit", "TR-HS-05", 2150, 2, 2, "Bhopal Hydraulics", ["TR-"]),
    ("Clutch plate", "TR-CP-06", 3400, 3, 1, "Sonalika dealer, Dewas", ["TR-"]),
    ("Fan belt (tractor)", "TR-FB-07", 540, 10, 3, "Malwa Agro Spares, Indore", ["TR-"]),
    ("Tyre tube (rear)", "TR-TT-08", 1250, 5, 2, "Jain Tyres, Indore", ["TR-"]),
    ("Battery 12V 100Ah", "TR-BT-09", 6200, 2, 1, "Exide dealer, Indore", ["TR-", "HC-"]),
    ("Grease cartridge", "GN-GC-10", 140, 40, 12, "Malwa Agro Spares, Indore", ["TR-", "HC-", "RT-", "SD-", "SR-"]),
    ("Engine oil 15W40 (5 L)", "GN-EO-11", 1650, 11, 6, "Malwa Agro Spares, Indore", ["TR-", "HC-"]),
    ("Combine V-belt set (feeder/thresher)", "HC-VB-12", 4800, 0, 2, "Preet Agro Parts, Ludhiana", ["HC-"]),
    ("Combine cutter-bar section", "HC-CB-13", 310, 18, 10, "Preet Agro Parts, Ludhiana", ["HC-"]),
    ("Threshing concave", "HC-TC-14", 9200, 1, 1, "Preet Agro Parts, Ludhiana", ["HC-"]),
    ("Combine chain (elevator)", "HC-CH-15", 2750, 3, 1, "Kartar Spares, Karnal", ["HC-"]),
    ("Rotavator blade (L)", "RT-BL-16", 215, 36, 24, "Rotary Tools, Ujjain", ["RT-"]),
    ("Rotavator blade (R)", "RT-BR-17", 215, 34, 24, "Rotary Tools, Ujjain", ["RT-"]),
    ("Rotavator gearbox oil", "RT-GO-18", 480, 8, 3, "Rotary Tools, Ujjain", ["RT-"]),
    ("Seed drill furrow opener", "SD-FO-19", 360, 22, 10, "Agri Implements, Dewas", ["SD-"]),
    ("Seed metering roller", "SD-MR-20", 890, 5, 2, "Agri Implements, Dewas", ["SD-"]),
    ("Seed tube", "SD-ST-21", 120, 30, 12, "Agri Implements, Dewas", ["SD-"]),
    ("Straw reaper blade set", "SR-BS-22", 1850, 4, 2, "Rotary Tools, Ujjain", ["SR-"]),
    ("Sprayer pump diaphragm", "ST-PD-23", 260, 12, 4, "Kisan Pumps, Indore", ["ST-"]),
    ("Water pump seal kit", "ST-WS-24", 340, 9, 3, "Kisan Pumps, Indore", ["ST-"]),
    ("Spark plug", "ST-SP-25", 95, 5, 6, "Kisan Pumps, Indore", ["ST-"]),
]
# Deliberately low (stock <= min): HC-VB-12 (0/2), TR-HS-05 (2/2), HC-TC-14 (1/1), ST-SP-25 (5/6).

INTERVALS = {"tractor": D("250"), "combine_harvester": D("300")}


class Command(BaseCommand):
    help = "Seed synthetic maintenance, spare-part and work-order demo data."

    @transaction.atomic
    def handle(self, *args, **options):
        self.seed_service_data()
        parts = self.seed_parts()
        self.seed_history(parts)
        self.seed_open_order(parts)
        low = [p.sku for p in services.low_stock_parts()]
        self.stdout.write(self.style.SUCCESS(
            f"Fleet seed done (synthetic demo data): {SparePart.objects.count()} parts ({len(low)} low: {', '.join(low)}), "
            f"{MaintenanceOrder.objects.count()} work orders, {BreakdownIncident.objects.count()} incidents."))

    def seed_service_data(self):
        today = timezone.localdate()
        for e in Equipment.objects.exclude(engine_hours__isnull=True):
            if e.last_service_hours is not None or e.next_service_hours is None:
                continue
            interval = INTERVALS.get(e.category, D("250"))
            e.service_interval_hours = interval
            e.last_service_hours = e.next_service_hours - interval
            used = max(e.engine_hours - e.last_service_hours, D(0))
            e.last_service_date = today - timedelta(days=max(int(used / D("6")), 3))  # roughly 6 engine hours a day
            e.mandatory_service_block = True
            e.service_block_margin_hours = D("25")
            e.manufacturer = e.manufacturer or (e.brand_model.split(" ")[0] if e.brand_model else "")
            e.model = e.model or e.brand_model
            overdue = e.engine_hours - e.next_service_hours
            e.condition = "poor" if overdue > 25 else "fair" if overdue > -50 else "good"
            e.save()

    def seed_parts(self):
        machines = list(Equipment.objects.all())
        out = {}
        for name, sku, cost, stock, minimum, supplier, prefixes in PARTS:
            part, created = SparePart.objects.get_or_create(sku=sku, defaults=dict(
                name=name, unit_cost=D(cost), stock=stock, min_stock=minimum, supplier=supplier))
            if created:
                part.compatible_equipment.set([m for m in machines if any(m.code.startswith(p) for p in prefixes)])
                StockMovement.objects.create(part=part, quantity=stock, kind="in", note="Opening stock (demo data)") if stock else None
            out[sku] = part
        return out

    def _order(self, code, issue, kind, days_ago, status, parts=(), cost=None, notes="", mechanic="Mohan Verma"):
        eq = Equipment.objects.filter(code=code).first()
        if not eq or MaintenanceOrder.objects.filter(equipment=eq, issue=issue).exists():
            return None
        order = MaintenanceOrder.objects.create(equipment=eq, issue=issue, kind=kind, status=status, assigned_mechanic=mechanic,
                                                priority="normal", estimated_cost=cost or 0, actual_cost=cost if status == "completed" else None,
                                                resolution_notes=notes)
        for part, qty in parts:
            MaintenanceOrderPart.objects.create(order=order, part=part, quantity=qty)
        opened = timezone.now() - timedelta(days=days_ago)
        MaintenanceOrder.objects.filter(pk=order.pk).update(
            opened_at=opened, completed_at=opened + timedelta(days=1) if status == "completed" else None,
            parts_consumed_at=opened + timedelta(days=1) if status == "completed" and parts else None)
        if status == "completed":
            for part, qty in parts:
                m = StockMovement.objects.create(part=part, quantity=-qty, kind="consume", work_order=order, note=f"Used on WO-{order.pk:05d} (demo data)")
                StockMovement.objects.filter(pk=m.pk).update(timestamp=opened + timedelta(days=1))
        return order

    def seed_history(self, parts):
        self._order("TR-01", "250 h service: oil, oil filter, fuel filter, grease", "preventive", 48, "completed",
                    [(parts["TR-OF-01"], 1), (parts["TR-FF-02"], 1), (parts["GN-GC-10"], 2)], D("2480"), "Routine service done.")
        self._order("TR-03", "Clutch slipping under load", "breakdown", 33, "completed", [(parts["TR-CP-06"], 1)], D("4950"),
                    "Clutch plate replaced, tested on a 2-acre run.")
        self._order("RT-01", "Replace worn rotavator blades", "preventive", 21, "completed",
                    [(parts["RT-BL-16"], 6), (parts["RT-BR-17"], 6)], D("2580"), "All 12 blades changed.")
        self._order("HC-01", "Pre-harvest inspection: belts, chains, cutter bar", "inspection", 12, "completed",
                    [(parts["HC-CB-13"], 4)], D("1240"), "Four cutter sections replaced.", mechanic="Dilip Rao")
        # One resolved incident (history only, no live blocker)
        order = self._order("TR-05", "Hydraulic hose burst while ploughing", "breakdown", 19, "completed",
                            [(parts["TR-HH-04"], 1)], D("1180"), "Hose replaced; checked for leaks.")
        eq = Equipment.objects.filter(code="TR-05").first()
        if order and eq and not BreakdownIncident.objects.filter(order=order).exists():
            inc = BreakdownIncident.objects.create(
                equipment=eq, description="Hydraulic hose burst while ploughing near Sanwer", severity="major",
                location_text="Sanwer road, Indore", status="resolved", order=order, mechanic_notes="Hose replaced on site.",
                latitude=D("22.9760"), longitude=D("75.8260"))
            at = timezone.now() - timedelta(days=19)
            BreakdownIncident.objects.filter(pk=inc.pk).update(reported_at=at, resolved_at=at + timedelta(days=1))

    def seed_open_order(self, parts):
        """The harvest-season story: HC-02 snapped belt, service overdue, spare belt set not in store."""
        self._order("HC-02", "Snapped feeder belt; 300 h service also overdue by 80 h", "breakdown", 2, "awaiting_parts",
                    [(parts["HC-VB-12"], 1)], D("5200"), mechanic="Dilip Rao")
        MaintenanceOrder.objects.filter(equipment__code="HC-02", issue__startswith="Snapped feeder belt").update(priority="urgent")
