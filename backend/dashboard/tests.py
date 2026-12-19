import logging
from datetime import datetime, timedelta
from decimal import Decimal as D
from unittest import mock

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from bookings.models import Booking
from config.testing import make_farmer, make_fleet, make_services, make_users
from finance.models import Invoice, Payment
from scheduling.models import Reservation

API = "/api/v1"
LEGACY_KEYS = {"generated_at", "totals", "finance", "activity", "equipment_breakdown", "today_schedule", "recent_bookings", "alerts"}
LEGACY_TOTALS = {"farmers", "fleet", "equipment_available", "equipment_in_use", "pending", "scheduled", "in_progress", "completed", "cancelled"}


def at(days=0, hour=9):
    d = timezone.localdate() + timedelta(days=days)
    return timezone.make_aware(datetime(d.year, d.month, d.day, hour))


class DashboardTests(TestCase):
    def setUp(self):
        logging.disable(logging.CRITICAL)
        self.addCleanup(logging.disable, logging.NOTSET)
        self.manager, self.op_user = make_users()
        self.farmer, self.svc, self.fleet = make_farmer(), make_services(), make_fleet()
        self.api = APIClient()
        self.api.force_authenticate(self.manager)
        self.start = (timezone.localdate() - timedelta(days=10)).isoformat()
        self.end = timezone.localdate().isoformat()
        self.q = f"range=custom&start={self.start}&end={self.end}"

    def invoice(self, total, paid=0, created=None, paid_at=None):
        b = Booking.objects.create(farmer=self.farmer, service=self.svc["seed"], requested_date=timezone.localdate(), quantity=D("4"),
                                   estimated_duration_hours=D("4"), agreed_rate=D("900"), estimated_amount=D("3600"), status="completed",
                                   completed_at=at(-2, 17))
        inv = Invoice.objects.create(reference=f"INV-D{b.id}", booking=b, farmer=self.farmer, total_amount=D(total), base_amount=D(total),
                                     amount_paid=D(paid), status="partial" if paid else "unpaid", due_date=timezone.localdate() + timedelta(days=30))
        Invoice.objects.filter(pk=inv.pk).update(created_at=created or at(-2))
        if paid:
            Payment.objects.create(invoice=inv, amount=D(paid), method="cash", paid_at=paid_at or at(-1))
        return inv

    def test_response_stays_backward_compatible(self):
        data = self.api.get(f"{API}/dashboard/").json()
        self.assertTrue(LEGACY_KEYS <= set(data))
        self.assertTrue(LEGACY_TOTALS <= set(data["totals"]))
        self.assertEqual(set(data["finance"]), {"invoiced", "collected", "outstanding"})
        self.assertEqual(len(data["activity"]), 14)
        # additive V2 block
        self.assertEqual(data["range"]["preset"], "month")
        self.assertIn("kpis", data)
        for k in ("farmers", "equipment", "jobs", "utilisation", "attention", "money"):
            self.assertIn(k, data["kpis"])

    def test_invoiced_and_collected_are_distinct(self):
        self.invoice("5000.00", paid="2000.00")
        self.invoice("3000.00")
        money = self.api.get(f"{API}/dashboard/?{self.q}").json()["kpis"]["money"]
        self.assertEqual(money["invoiced"], 8000.0)
        self.assertEqual(money["collected"], 2000.0)
        self.assertEqual(money["outstanding_total"], 6000.0)

    def test_range_filter_applies_to_the_kpis(self):
        self.invoice("5000.00", paid="2000.00", created=at(-40), paid_at=at(-39))  # a month+ ago, outside the 10-day range
        self.invoice("1000.00", created=at(-2))
        k = self.api.get(f"{API}/dashboard/?{self.q}").json()["kpis"]
        self.assertEqual(k["money"]["invoiced"], 1000.0)
        self.assertEqual(k["money"]["collected"], 0.0)
        self.assertEqual(k["money"]["outstanding_total"], 4000.0)  # a balance, so range independent
        self.assertEqual(k["money"]["outstanding_from_range"], 1000.0)
        self.assertEqual(k["jobs"]["completed_in_range"], 2)  # both helper bookings completed 2 days ago

    def test_costs_and_emi_kpis_read_their_tables(self):
        from fieldwork.models import FuelLog
        from finance.models import EmiPayment, EquipmentAsset, PayPeriod, WageEntry
        from fleet.models import MaintenanceOrder
        t = self.fleet["tractor"]
        FuelLog.objects.create(equipment=t, filled_at=at(-2, 7), litres=D("10"), cost_per_litre=D("90"), total_cost=D("900.00"))
        FuelLog.objects.create(equipment=t, filled_at=at(-50, 7), litres=D("10"), cost_per_litre=D("90"), total_cost=D("111.00"))
        MaintenanceOrder.objects.create(equipment=t, issue="x", status="completed", completed_at=at(-1), actual_cost=D("250.00"))
        b = Booking.objects.create(farmer=self.farmer, service=self.svc["seed"], requested_date=timezone.localdate(), quantity=D("4"),
                                   estimated_duration_hours=D("4"), agreed_rate=D("900"), estimated_amount=D("3600"), status="completed")
        period = PayPeriod.objects.create(start=at(-30).date(), end=at(30).date())
        WageEntry.objects.create(period=period, operator=self.fleet["operator"], booking=b, work_date=at(-2).date(), approved_hours=D("4"),
                                 regular_hours=D("4"), rate=D("100"), amount=D("400.00"))
        asset = EquipmentAsset.objects.create(name="Loan", purchase_cost=D("100000"), emi_amount=D("5000"))
        today = timezone.localdate()
        EmiPayment.objects.create(asset=asset, sequence=1, due_date=today + timedelta(days=10), amount=D("5000"))
        EmiPayment.objects.create(asset=asset, sequence=2, due_date=today + timedelta(days=45), amount=D("5000"))  # beyond 30 days
        EmiPayment.objects.create(asset=asset, sequence=3, due_date=today - timedelta(days=3), amount=D("5000"))
        m = self.api.get(f"{API}/dashboard/?{self.q}").json()["kpis"]["money"]
        self.assertEqual((m["fuel_cost"], m["maintenance_cost"], m["operator_wages"]), (900.0, 250.0, 400.0))
        self.assertEqual(m["operating_costs"], 1550.0)
        self.assertEqual((m["emi"]["upcoming_total"], m["emi"]["upcoming_count"], m["emi"]["overdue_total"]), (5000.0, 1, 5000.0))

    def test_equipment_needing_attention(self):
        from equipment.models import Equipment
        Equipment.objects.filter(pk=self.fleet["tractor"].pk).update(engine_hours=D("600"), next_service_hours=D("500"))
        Equipment.objects.filter(pk=self.fleet["combine"].pk).update(status="breakdown")
        att = self.api.get(f"{API}/dashboard/").json()["kpis"]["attention"]
        self.assertEqual(att["count"], 2)
        self.assertEqual([i["state"] for i in att["items"]], ["breakdown", "service_overdue"])

    def test_utilisation_kpi_uses_reserved_hours(self):
        b = Booking.objects.create(farmer=self.farmer, service=self.svc["seed"], requested_date=timezone.localdate(), quantity=D("4"),
                                   estimated_duration_hours=D("4"), agreed_rate=D("900"), estimated_amount=D("3600"), status="scheduled")
        Reservation.objects.create(booking=b, equipment=self.fleet["tractor"], start=at(-1, 6), end=at(-1, 18))
        u = self.api.get(f"{API}/dashboard/?{self.q}").json()["kpis"]["utilisation"]
        self.assertEqual(u["reserved_hours"], 12.0)
        self.assertGreater(u["pct"], 0)

    def test_empty_database_does_not_500(self):
        res = self.api.get(f"{API}/dashboard/?range=season")
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.json()["kpis"]["money"]["invoiced"], 0.0)

    def test_a_broken_optional_source_is_reported_not_fatal(self):
        with mock.patch("fleet.services.maintenance_status", side_effect=RuntimeError("fleet tables missing")), \
                mock.patch("fieldwork.models.FuelLog.objects") as fuel:
            fuel.filter.side_effect = RuntimeError("no such table")
            res = self.api.get(f"{API}/dashboard/?{self.q}")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertIn("equipment_attention", data["warnings"])
        self.assertIn("fuel", data["warnings"])
        self.assertIsNone(data["kpis"]["attention"])
        self.assertIsNone(data["kpis"]["money"]["fuel_cost"])
        self.assertEqual(data["kpis"]["money"]["invoiced"], 0.0)  # healthy sections still present
        self.assertTrue(LEGACY_KEYS <= set(data))

    def test_presets_and_bad_custom_range(self):
        for p in ("today", "week", "month", "season"):
            self.assertEqual(self.api.get(f"{API}/dashboard/?range={p}").json()["range"]["preset"], p)
        self.assertEqual(self.api.get(f"{API}/dashboard/?range=custom&start=2026-12-01").status_code, 400)
        self.assertEqual(self.api.get(f"{API}/dashboard/?range=century").status_code, 400)

    def test_operator_gets_no_money_anywhere(self):
        self.invoice("5000.00", paid="2000.00")
        c = APIClient()
        c.force_authenticate(self.op_user)
        res = c.get(f"{API}/dashboard/?{self.q}")
        self.assertEqual(res.status_code, 200)
        data = res.json()
        self.assertIsNone(data["finance"])
        self.assertIsNone(data["kpis"]["money"])
        self.assertNotIn("5000", str(data["kpis"]))
