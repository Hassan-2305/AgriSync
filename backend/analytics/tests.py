import csv
import io
import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal as D
from unittest import mock

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from bookings.models import Booking, Service
from config.testing import make_farmer, make_fleet, make_services, make_users
from equipment.models import Equipment, Operator
from farmers.models import Village
from finance.models import EmiPayment, EquipmentAsset, Invoice, PayPeriod, SubsidyClaim, WageEntry
from scheduling.models import OperatorLeave, Reservation

from . import actions, exports
from . import intelligence as iq
from . import profitability as pf
from .common import split_amount
from .models import AlertState
from .ranges import resolve_range, season_bounds, season_of_month

API = "/api/v1"


def at(days=0, hour=9):
    d = timezone.localdate() + timedelta(days=days)
    return timezone.make_aware(datetime(d.year, d.month, d.day, hour))


class Base(TestCase):
    def setUp(self):
        self.manager, self.op_user = make_users()
        self.farmer, self.svc, self.fleet = make_farmer(), make_services(), make_fleet()
        self.api = APIClient()
        self.api.force_authenticate(self.manager)
        self.rng = resolve_range("custom", (timezone.localdate() - timedelta(days=10)).isoformat(), timezone.localdate().isoformat())

    def booking(self, status="pending", service="seed", farmer=None, **kw):
        defaults = dict(farmer=farmer or self.farmer, service=self.svc[service], requested_date=timezone.localdate(), quantity=D("4"),
                        estimated_duration_hours=D("4"), agreed_rate=D("900"), estimated_amount=D("3600"), status=status)
        defaults.update(kw)
        return Booking.objects.create(**defaults)

    def reserve(self, booking, equipment=None, operator=None, start=None, hours=4):
        start = start or at(-3, 8)
        return Reservation.objects.create(booking=booking, equipment=equipment, operator=operator, start=start, end=start + timedelta(hours=hours))

    def job(self, machines, total, paid=0, hours=4, days_ago=2, wage=None, **kw):
        """A completed job on `machines`, each reserved for `hours`, invoiced `total`, `paid` received."""
        done = at(-days_ago, 17)
        b = self.booking("completed", completed_at=done, actual_start=done - timedelta(hours=hours), actual_end=done,
                         actual_quantity=D("4"), scheduled_start=done - timedelta(hours=hours), scheduled_end=done, **kw)
        for m in machines:
            self.reserve(b, equipment=m, start=done - timedelta(hours=hours), hours=hours)
        inv = Invoice.objects.create(reference=f"INV-T{b.id}", booking=b, farmer=b.farmer, total_amount=D(total), base_amount=D(total),
                                     amount_paid=D(paid), due_date=timezone.localdate() + timedelta(days=30),
                                     status="paid" if D(paid) >= D(total) else ("partial" if D(paid) else "unpaid"))
        if wage is not None:
            period, _ = PayPeriod.objects.get_or_create(start=at(-30).date(), end=at(30).date())
            WageEntry.objects.create(period=period, operator=self.fleet["operator"], booking=b, work_date=done.date(), approved_hours=D(hours),
                                     regular_hours=D(hours), rate=D("100"), amount=D(wage))
        return b, inv


# ------------------------------------------------------------------ ranges
class RangeTests(TestCase):
    def test_season_months_cover_the_year_once(self):
        got = {m: season_of_month(m) for m in range(1, 13)}
        self.assertEqual([got[m] for m in (6, 7, 8, 9, 10)], ["kharif"] * 5)
        self.assertEqual([got[m] for m in (11, 12, 1, 2, 3)], ["rabi"] * 5)
        self.assertEqual([got[4], got[5]], ["zaid", "zaid"])

    def test_rabi_wraps_the_year_end(self):
        self.assertEqual(season_bounds(date(2026, 12, 19)), ("rabi", date(2026, 11, 1), date(2027, 3, 31)))
        self.assertEqual(season_bounds(date(2027, 2, 10)), ("rabi", date(2026, 11, 1), date(2027, 3, 31)))
        self.assertEqual(season_bounds(date(2026, 6, 1)), ("kharif", date(2026, 6, 1), date(2026, 10, 31)))
        self.assertEqual(season_bounds(date(2026, 10, 31))[2], date(2026, 10, 31))
        self.assertEqual(season_bounds(date(2026, 4, 30)), ("zaid", date(2026, 4, 1), date(2026, 5, 31)))

    def test_presets_and_boundaries(self):
        today = date(2026, 12, 19)  # a Saturday
        week = resolve_range("week", today=today)
        self.assertEqual((week.start, week.end), (date(2026, 12, 14), date(2026, 12, 20)))
        month = resolve_range("month", today=today)
        self.assertEqual((month.start, month.end), (date(2026, 12, 1), date(2026, 12, 31)))
        self.assertEqual(resolve_range("today", today=today).days, 1)
        self.assertEqual(resolve_range("last12", today=today).start, date(2026, 1, 1))
        self.assertEqual(resolve_range("month", today=date(2028, 2, 10)).end, date(2028, 2, 29))

    def test_end_datetime_is_exclusive_next_midnight(self):
        r = resolve_range("custom", "2026-12-01", "2026-12-01")
        self.assertEqual(timezone.localtime(r.end_dt).date(), date(2026, 12, 2))
        self.assertEqual((r.end_dt - r.start_dt).total_seconds(), 86400)

    def test_custom_validation(self):
        from config.exceptions import BusinessError
        for args in [("custom", None, None), ("custom", "2026-12-05", "2026-12-01"), ("custom", "nope", "2026-12-01"), ("bogus",)]:
            with self.assertRaises(BusinessError):
                resolve_range(*args)

    def test_elapsed_days_never_counts_the_future(self):
        r = resolve_range("month", today=date(2026, 12, 19))
        self.assertEqual(r.elapsed_days(date(2026, 12, 19)), 19)
        self.assertEqual(r.elapsed_days(date(2026, 11, 1)), 0)


# ------------------------------------------------------------------ profitability
class ProfitabilityTests(Base):
    def row(self, data, eq):
        return next(r for r in data["rows"] if r["id"] == eq.id)

    def test_two_machine_booking_is_not_double_counted(self):
        f = self.fleet
        self.job([f["tractor"], f["seed_drill"]], total="8000.00", paid="2000.00")
        d = pf.machine_profitability(self.rng)
        t, s = self.row(d, f["tractor"]), self.row(d, f["seed_drill"])
        self.assertEqual(t["revenue_invoiced"], D("4000.00"))
        self.assertEqual(s["revenue_invoiced"], D("4000.00"))
        self.assertEqual(sum(r["revenue_invoiced"] for r in d["rows"]), D("8000.00"))
        self.assertEqual(d["totals"]["revenue_invoiced"], D("8000.00"))
        self.assertEqual(t["revenue_collected"] + s["revenue_collected"], D("2000.00"))
        self.assertEqual(d["totals"]["jobs"], 1)

    def test_split_is_by_reserved_hours_and_exact_to_the_paisa(self):
        self.assertEqual(sum(split_amount(D("1000.00"), [D(3), D(3), D(3)])), D("1000.00"))
        self.assertEqual(split_amount(D("9000.00"), [D(6), D(3)]), [D("6000.00"), D("3000.00")])
        f = self.fleet
        b, _ = self.job([f["tractor"]], total="9000.00", hours=6)
        self.reserve(b, equipment=f["seed_drill"], start=at(-2, 7), hours=3)  # second machine 3 h vs tractor 6 h
        d = pf.machine_profitability(self.rng)
        self.assertEqual(self.row(d, f["tractor"])["revenue_invoiced"], D("6000.00"))
        self.assertEqual(self.row(d, f["seed_drill"])["revenue_invoiced"], D("3000.00"))

    def test_operating_contribution_math_and_cash_vs_invoiced(self):
        from fieldwork.models import FuelLog
        from fleet.models import MaintenanceOrder
        t = self.fleet["tractor"]
        self.job([t], total="4000.00", paid="1000.00", wage="500.00")
        FuelLog.objects.create(equipment=t, filled_at=at(-2, 7), litres=D("10"), cost_per_litre=D("90"), total_cost=D("900.00"))
        MaintenanceOrder.objects.create(equipment=t, issue="belt", status="completed", completed_at=at(-1), actual_cost=D("250.00"))
        FuelLog.objects.create(equipment=t, filled_at=at(-60), litres=D("10"), cost_per_litre=D("90"), total_cost=D("777.00"))  # outside range
        r = self.row(pf.machine_profitability(self.rng), t)
        self.assertEqual(r["revenue_invoiced"], D("4000.00"))
        self.assertEqual(r["revenue_collected"], D("1000.00"))  # cash is NOT revenue
        self.assertEqual((r["fuel_cost"], r["maintenance_cost"], r["operator_cost"]), (D("900.00"), D("250.00"), D("500.00")))
        self.assertEqual(r["operating_contribution"], D("4000.00") - D("900.00") - D("250.00") - D("500.00"))
        self.assertEqual(r["operating_hours"], D("4.00"))
        self.assertEqual(r["cost_per_hour"], D("412.50"))  # (900 + 250 + 500) / 4 h

    def test_job_outside_the_range_is_excluded(self):
        self.job([self.fleet["tractor"]], total="4000.00", days_ago=40)
        self.assertEqual(pf.machine_profitability(self.rng)["totals"]["revenue_invoiced"], D("0.00"))

    def test_job_without_machine_is_reported_as_unattributed(self):
        self.job([], total="1500.00")
        d = pf.machine_profitability(self.rng)
        self.assertEqual(d["totals"]["unattributed"]["revenue_invoiced"], D("1500.00"))
        self.assertEqual(d["totals"]["revenue_invoiced"], D("1500.00"))
        self.assertEqual(sum(r["revenue_invoiced"] for r in d["rows"]), D("0.00"))

    def test_window_hours_clips_to_working_window(self):
        d = timezone.localdate()
        mk = lambda h: timezone.make_aware(datetime(d.year, d.month, d.day, h))  # noqa: E731
        self.assertEqual(pf.window_hours(mk(5), mk(7)), D("1.00"))
        self.assertEqual(pf.window_hours(mk(17), mk(19)), D("1.00"))
        self.assertEqual(pf.window_hours(mk(6), mk(18)), D("12.00"))
        self.assertEqual(pf.window_hours(mk(19), mk(23)), D("0.00"))

    def test_utilisation_and_underutilised_flag(self):
        f = self.fleet
        busy = Equipment.objects.create(code="TR-B", name="Busy", category="tractor")
        Equipment.objects.filter(pk__in=[busy.pk, f["tractor"].pk]).update(created_at=at(-30))
        for day in range(1, 6):  # a full 12 h working day on each of 5 days
            self.reserve(self.booking("scheduled"), equipment=busy, start=at(-day, 6), hours=12)
        d = pf.machine_profitability(self.rng, today=timezone.localdate())
        r = self.row(d, busy)
        self.assertEqual(r["reserved_hours"], D("60.00"))
        self.assertNotIn("underutilised", r["flags"])
        idle = self.row(d, f["tractor"])
        self.assertEqual(idle["reserved_hours"], D("0"))
        self.assertIn("underutilised", idle["flags"])
        self.assertEqual(idle["utilisation_pct"], 0.0)

    def test_cancelled_bookings_do_not_count_as_utilisation(self):
        t = self.fleet["tractor"]
        self.reserve(self.booking("cancelled"), equipment=t, start=at(-2, 6), hours=12)
        self.assertEqual(self.row(pf.machine_profitability(self.rng), t)["reserved_hours"], D("0"))

    def test_high_cost_per_hour_flag(self):
        from fieldwork.models import FuelLog
        tractors = [self.fleet["tractor"]] + [Equipment.objects.create(code=f"TR-X{i}", name="x", category="tractor") for i in range(3)]
        for i, m in enumerate(tractors):
            self.job([m], total="4000.00")
            FuelLog.objects.create(equipment=m, filled_at=at(-2, 7), litres=D("1"), cost_per_litre=D("1"), total_cost=D("4000.00") if i == 0 else D("400.00"))
        d = pf.machine_profitability(self.rng)
        self.assertIn("high_cost_per_hour", self.row(d, tractors[0])["flags"])
        self.assertNotIn("high_cost_per_hour", self.row(d, tractors[1])["flags"])

    def test_endpoint_is_manager_only_and_carries_method_text(self):
        self.job([self.fleet["tractor"]], total="4000.00")
        res = self.api.get(f"{API}/analytics/profitability/?range=custom&start={self.rng.start}&end={self.rng.end}")
        self.assertEqual(res.status_code, 200)
        self.assertTrue(any("not accounting profit" in m.lower() for m in res.json()["method"]))
        op = APIClient()
        op.force_authenticate(self.op_user)
        for path in ("analytics/profitability/", "analytics/villages/", "analytics/export/villages/", "analytics/seasonal/"):
            self.assertEqual(op.get(f"{API}/{path}").status_code, 403, path)
        self.assertEqual(self.api.get(f"{API}/analytics/profitability/?range=custom&start=2026-12-05&end=2026-12-01").status_code, 400)


# ------------------------------------------------------------------ intelligence
class IntelligenceTests(Base):
    def test_village_revenue_and_outstanding(self):
        other_v = Village.objects.create(name="Mhow")
        f2 = make_farmer(phone="9000000002", name="Second")
        f2.village = other_v
        f2.save()
        self.job([self.fleet["tractor"]], total="4000.00", paid="1000.00")
        self.job([self.fleet["combine"]], total="3000.00", paid="3000.00", farmer=f2)
        d = iq.village_report(self.rng)
        by = {r["village"]: r for r in d["rows"]}
        self.assertEqual(by["Sanwer"]["revenue_invoiced"], D("4000.00"))
        self.assertEqual(by["Sanwer"]["outstanding"], D("3000.00"))
        self.assertEqual(by["Mhow"]["outstanding"], D("0.00"))
        self.assertEqual(d["totals"]["revenue_invoiced"], D("7000.00"))

    def test_crop_usage_uses_field_crop(self):
        from crm.models import FarmField
        from farmers.models import LandUnit
        fld = FarmField.objects.create(farmer=self.farmer, name="F1", village=self.farmer.village, crop="wheat", original_area=D("5"),
                                       original_unit=LandUnit.objects.get(code="acre"), conversion_factor_used=D("1"), declared_acres=D("5"))
        self.booking("pending", field=fld)
        self.booking("pending")
        by = {r["crop"]: r for r in iq.crop_report(self.rng)["rows"]}
        self.assertEqual(by["Wheat"]["services"], {"Seed Drill": 1})
        self.assertEqual(by["Not recorded"]["total"], 1)

    def test_waiting_time_and_on_time(self):
        created = at(-5, 9)
        ok = self.booking("completed")
        Booking.objects.filter(pk=ok.pk).update(created_at=created, scheduled_start=created + timedelta(hours=48), scheduled_end=created + timedelta(hours=52),
                                                started_at=created + timedelta(hours=48), completed_at=created + timedelta(hours=53))  # 1 h late: inside the grace
        late = self.booking("completed", needed_by=timezone.localdate() - timedelta(days=4))
        Booking.objects.filter(pk=late.pk).update(created_at=created, scheduled_start=created + timedelta(hours=24),
                                                  scheduled_end=created + timedelta(hours=28), completed_at=created + timedelta(hours=40))
        d = iq.service_level_report(self.rng)
        self.assertEqual(d["waiting"]["count"], 2)
        self.assertEqual(d["waiting"]["avg_hours"], 36.0)  # (48 + 24) / 2
        self.assertEqual((d["on_time"]["on_time"], d["on_time"]["late"]), (1, 1))
        self.assertEqual(d["on_time"]["on_time_pct"], 50.0)
        self.assertEqual(len(d["on_time"]["late_jobs"]), 1)

    def test_downtime_counts_overlapping_incident_and_order_once(self):
        from fleet.models import BreakdownIncident, MaintenanceOrder
        t = self.fleet["tractor"]
        start = at(-3, 8)
        inc = BreakdownIncident.objects.create(equipment=t, description="belt", status="resolved", resolved_at=start + timedelta(hours=10))
        BreakdownIncident.objects.filter(pk=inc.pk).update(reported_at=start)
        o = MaintenanceOrder.objects.create(equipment=t, issue="belt", kind="breakdown", status="completed", completed_at=start + timedelta(hours=8),
                                            actual_cost=D("100"))
        MaintenanceOrder.objects.filter(pk=o.pk).update(opened_at=start + timedelta(hours=2))
        row = next(r for r in iq.downtime_report(self.rng)["rows"] if r["id"] == t.id)
        self.assertEqual(row["downtime_hours"], D("10.0"))  # union of [0h,10h] and [2h,8h], not 16
        self.assertEqual((row["incidents"], row["work_orders"]), (1, 1))

    def test_seasonal_has_every_month_and_season_roll_up(self):
        self.booking("pending", requested_date=date(2026, 11, 20))
        d = iq.seasonal_report(resolve_range("custom", "2026-10-01", "2026-12-31"))
        self.assertEqual([m["month"] for m in d["months"]], ["2026-10", "2026-11", "2026-12"])
        nov = next(m for m in d["months"] if m["month"] == "2026-11")
        self.assertEqual((nov["bookings"], nov["season"]), (1, "rabi"))
        self.assertEqual({s["season"] for s in d["seasons"]}, {"kharif", "rabi"})

    def test_drilldown_filters(self):
        b = self.booking("pending")
        today = str(timezone.localdate())
        d = iq.drilldown(resolve_range("custom", today, today), "village", self.farmer.village_id)
        self.assertEqual([r["id"] for r in d["rows"]], [b.id])
        self.assertEqual(iq.drilldown(self.rng, "service", self.svc["tools"].id)["rows"], [])
        self.assertEqual(self.api.get(f"{API}/analytics/drilldown/?dimension=village&value=abc").status_code, 400)


# ------------------------------------------------------------------ CSV
class CsvTests(Base):
    def get_rows(self, path):
        res = self.api.get(f"{API}/{path}")
        self.assertEqual(res.status_code, 200)
        self.assertIn("text/csv", res["Content-Type"])
        body = b"".join(res.streaming_content).decode("utf-8")
        self.assertTrue(body.startswith("\ufeff"))
        return list(csv.reader(io.StringIO(body.lstrip("\ufeff"), newline="")))

    def test_escaping_quotes_commas_newlines_and_formula_injection(self):
        for i, name in enumerate(['=HYPERLINK("http://x","y")', 'Big, "Quoted"\nVillage', "+cmd"]):
            v = Village.objects.create(name=name)
            f = make_farmer(phone=f"90000{i:05d}", name="N")
            f.village = v
            f.save()
            self.booking("pending", farmer=f)
        rows = self.get_rows(f"analytics/export/villages/?range=custom&start={self.rng.start}&end={self.rng.end}")
        names = [r[0] for r in rows[1:]]
        self.assertIn("'=HYPERLINK(\"http://x\",\"y\")", names)  # neutralised; quotes survived the round trip
        self.assertIn('Big, "Quoted"\nVillage', names)           # comma/quote/newline kept inside ONE cell
        self.assertIn("'+cmd", names)
        self.assertTrue(all(len(r) == len(rows[0]) for r in rows))

    def test_negative_numbers_are_not_mangled(self):
        self.assertEqual(exports.safe_cell(D("-12.50")), "-12.50")
        self.assertEqual(exports.safe_cell("-bad"), "'-bad")
        self.assertEqual(exports.safe_cell(None), "")

    def test_every_report_exports_and_unknown_is_404(self):
        q = f"?range=custom&start={self.rng.start}&end={self.rng.end}"
        for r in ("profitability", "villages", "services", "crops", "seasonal", "service-levels", "downtime"):
            self.assertGreaterEqual(len(self.get_rows(f"analytics/export/{r}/{q}")), 1, r)
        self.assertEqual(self.api.get(f"{API}/analytics/export/nope/{q}").status_code, 404)


# ------------------------------------------------------------------ action centre
class ActionTests(Base):
    def alerts(self):
        return actions.list_alerts(self.manager, status="all")["results"]

    def find(self, key):
        return next((a for a in self.alerts() if a["key"] == key), None)

    def test_harvest_followup_pending_alert_after_one_day(self):
        from bookings.models import FollowUp
        reaper = Service.objects.create(code="straw", name="Straw Reaper", billing_unit="acre", unit_price=D("700"),
                                        required_categories=["tractor", "straw_reaper"], operator_skill="straw_reaper", acres_per_hour=D("2.5"))
        src = self.booking("completed", service="combine", actual_quantity=D("3"))
        f = FollowUp.objects.create(source_booking=src, target_service=reaper, recommended_quantity=D("3"), recommended_date=timezone.localdate())
        self.assertIsNone(self.find(f"harvest_followup:{f.id}"))  # younger than a day
        FollowUp.objects.filter(pk=f.pk).update(created_at=timezone.now() - timedelta(days=2))
        a = self.find(f"harvest_followup:{f.id}")
        self.assertEqual((a["type"], a["severity"], a["link"]), ("harvest_followup_pending", "medium", "/bookings?tab=followups"))
        FollowUp.objects.filter(pk=f.pk).update(status="dismissed")  # decided -> alert disappears by itself
        self.assertIsNone(self.find(f"harvest_followup:{f.id}"))

    def test_maintenance_overdue(self):
        t = self.fleet["tractor"]
        Equipment.objects.filter(pk=t.pk).update(engine_hours=D("530"), next_service_hours=D("500"))
        a = self.find(f"maintenance:{t.id}")
        self.assertEqual((a["type"], a["severity"], a["link"]), ("maintenance_due", "high", "/fleet"))
        self.assertIn("30 h", a["title"])
        self.assertEqual(a["entity"]["id"], t.id)
        Equipment.objects.filter(pk=t.pk).update(next_service_hours=D("1000"))  # serviced -> disappears by itself
        self.assertIsNone(self.find(f"maintenance:{t.id}"))

    def test_breakdown_affecting_bookings(self):
        t = self.fleet["tractor"]
        b = self.booking("scheduled")
        self.reserve(b, equipment=t, start=timezone.now() + timedelta(hours=5), hours=3)
        Equipment.objects.filter(pk=t.pk).update(status="breakdown")
        a = self.find(f"breakdown:{t.id}")
        self.assertEqual((a["type"], a["severity"]), ("breakdown_bookings", "critical"))
        self.assertIn(b.reference, a["explanation"])

    def test_urgent_unassigned_and_needed_by(self):
        b = self.booking("pending", urgency=2, urgency_reason="rain coming")
        c = self.booking("pending", needed_by=timezone.localdate() + timedelta(days=2))
        far = self.booking("pending", needed_by=timezone.localdate() + timedelta(days=30))
        calm = self.booking("pending")
        self.assertEqual(self.find(f"unassigned:{b.id}")["severity"], "critical")
        self.assertEqual(self.find(f"unassigned:{c.id}")["severity"], "high")
        self.assertIsNone(self.find(f"unassigned:{calm.id}"))
        self.assertIsNone(self.find(f"unassigned:{far.id}"))
        Booking.objects.filter(pk=b.pk).update(status="scheduled")
        self.assertIsNone(self.find(f"unassigned:{b.id}"))

    def test_operator_leave_conflict(self):
        op = self.fleet["operator"]
        b = self.booking("scheduled")
        self.reserve(b, operator=op, start=at(2, 8), hours=4)
        today = timezone.localdate()
        lv = OperatorLeave.objects.create(operator=op, start_date=today + timedelta(days=1), end_date=today + timedelta(days=3), reason="wedding")
        a = self.find(f"leave:{lv.id}")
        self.assertEqual((a["type"], a["link"]), ("leave_conflict", "/scheduling"))
        self.assertIn(b.reference, a["explanation"])
        far = OperatorLeave.objects.create(operator=op, start_date=today + timedelta(days=10), end_date=today + timedelta(days=11))
        self.assertIsNone(self.find(f"leave:{far.id}"))

    def test_rainfall_disruption_uses_weather_service(self):
        b = self.booking("scheduled")
        row = {"booking_id": b.id, "reference": b.reference, "farmer": "Test Farmer", "service": "Seed Drill", "village_id": 1, "village": "Sanwer",
               "scheduled_date": (timezone.localdate() + timedelta(days=1)).isoformat(), "reasons": ["Heavy rain forecast (42 mm)."],
               "simulated": True, "suggested_dates": []}
        with mock.patch("weather.services.affected_bookings", return_value=[row]):
            a = self.find(f"rain:{b.id}")
        self.assertEqual((a["type"], a["severity"], a["link"]), ("rain_risk", "high", "/weather"))
        self.assertIn("simulated", a["explanation"])

    def test_tool_return_overdue(self):
        from toolrental.models import ToolRental, ToolUnit
        tool = ToolUnit.objects.create(code="SPR-9", name="Sprayer")
        r = ToolRental.objects.create(tool=tool, farmer=self.farmer, checkout_at=at(-9), expected_return_date=timezone.localdate() - timedelta(days=4),
                                      daily_rate=D("100"), deposit_amount=D("500"))
        a = self.find(f"tool:{r.id}")
        self.assertEqual((a["type"], a["severity"], a["link"]), ("tool_overdue", "high", "/tools"))
        ToolRental.objects.filter(pk=r.pk).update(expected_return_date=timezone.localdate() + timedelta(days=1))
        self.assertIsNone(self.find(f"tool:{r.id}"))

    def test_low_spare_parts_stock(self):
        from fleet.models import SparePart
        p = SparePart.objects.create(name="Belt set", sku="BLT-1", stock=0, min_stock=2)
        ok = SparePart.objects.create(name="Oil", sku="OIL-1", stock=10, min_stock=2)
        self.assertEqual(self.find(f"part:{p.id}")["severity"], "high")
        self.assertIsNone(self.find(f"part:{ok.id}"))

    def test_farmer_payment_overdue_and_clears_when_paid(self):
        _, inv = self.job([self.fleet["tractor"]], total="5000.00", paid="1000.00")
        Invoice.objects.filter(pk=inv.pk).update(due_date=timezone.localdate() - timedelta(days=45))
        a = self.find(f"dues:{self.farmer.id}")
        self.assertEqual((a["severity"], a["link"]), ("high", f"/khata?farmer={self.farmer.id}"))
        self.assertIn("4,000", a["title"])
        Invoice.objects.filter(pk=inv.pk).update(amount_paid=D("5000.00"), status="paid")
        self.assertIsNone(self.find(f"dues:{self.farmer.id}"))

    def test_deferred_until_harvest_is_not_overdue_by_agreement(self):
        _, inv = self.job([self.fleet["tractor"]], total="5000.00")
        Invoice.objects.filter(pk=inv.pk).update(due_date=timezone.localdate() - timedelta(days=45), deferred_until_harvest=True,
                                                 expected_payment_date=timezone.localdate() + timedelta(days=60))
        self.assertIsNone(self.find(f"dues:{self.farmer.id}"))

    def test_emi_due_and_subsidy_pending(self):
        asset = EquipmentAsset.objects.create(name="Loan tractor", purchase_cost=D("500000"), financed_amount=D("400000"), emi_amount=D("14500"),
                                              tenure_months=48)
        today = timezone.localdate()
        e = EmiPayment.objects.create(asset=asset, sequence=1, due_date=today - timedelta(days=2), amount=D("14500"))
        EmiPayment.objects.create(asset=asset, sequence=2, due_date=today + timedelta(days=20), amount=D("14500"))  # outside the 7-day window
        a = self.find(f"emi:{e.id}")
        self.assertEqual((a["type"], a["severity"], a["link"]), ("emi_due", "critical", "/equipment-finance"))
        self.assertEqual(len([x for x in self.alerts() if x["type"] == "emi_due"]), 1)
        c = SubsidyClaim.objects.create(asset=asset, scheme_name="Example scheme", eligible_cost=D("500000"), expected_amount=D("200000"),
                                        status="applied", documents=[{"name": "a", "received": False}])
        s = self.find(f"subsidy:{c.id}")
        self.assertEqual(s["type"], "subsidy_pending")
        self.assertIn("1 document", s["explanation"])
        SubsidyClaim.objects.filter(pk=c.pk).update(status="received")
        self.assertIsNone(self.find(f"subsidy:{c.id}"))

    def test_open_missed_call_request(self):
        from crm.models import BookingRequest
        r = BookingRequest.objects.create(phone="9812345678", source="missed_call")
        BookingRequest.objects.filter(pk=r.pk).update(created_at=timezone.now() - timedelta(hours=30))
        done = BookingRequest.objects.create(phone="9812345679", source="missed_call", status="closed")
        a = self.find(f"request:{r.id}")
        self.assertEqual((a["severity"], a["link"]), ("high", "/inbox"))
        self.assertIsNone(self.find(f"request:{done.id}"))

    def test_disputed_field_job_and_sync_conflict(self):
        from fieldwork.models import JobExecution, SyncOperation
        b = self.booking("in_progress")
        x = JobExecution.objects.create(booking=b, operator=self.fleet["operator"], start_at=at(-1), status="disputed",
                                        review_reason="Farmer says 2 acres less")
        a = self.find(f"dispute:{x.id}")
        self.assertEqual((a["type"], a["link"]), ("field_dispute", f"/bookings?booking={b.id}"))
        self.assertIn("2 acres less", a["explanation"])
        s = SyncOperation.objects.create(op_id=uuid.uuid4(), user=self.op_user, type="complete", booking=b, status="conflict",
                                         message="Job already completed")
        self.assertEqual(self.find(f"sync:{s.id}")["type"], "sync_conflict")
        SyncOperation.objects.filter(pk=s.pk).update(resolved=True)
        self.assertIsNone(self.find(f"sync:{s.id}"))

    def test_alert_shape(self):
        self.booking("pending", urgency=2)
        a = self.alerts()[0]
        for k in ("key", "type", "severity", "title", "explanation", "entity", "recommended_action", "link", "timestamp", "status"):
            self.assertIn(k, a)
        self.assertEqual(set(a["entity"]), {"type", "id", "label"})
        self.assertTrue(a["link"].startswith("/"))

    # ---- persistence & auto-clear
    def test_acknowledge_persists_and_leaves_open_counts(self):
        b = self.booking("pending", urgency=2)
        key = f"unassigned:{b.id}"
        res = self.api.post(f"{API}/actions/acknowledge/", {"key": key, "note": "calling farmer"}, format="json")
        self.assertEqual(res.status_code, 200)
        st = AlertState.objects.get(key=key)
        self.assertEqual((st.status, st.by_id, st.note), ("acknowledged", self.manager.id, "calling farmer"))
        self.assertEqual(self.find(key)["status"], "acknowledged")
        s = self.api.get(f"{API}/actions/summary/").json()
        self.assertEqual((s["open"], s["acknowledged"]), (0, 1))
        self.assertEqual(len(self.api.get(f"{API}/actions/").json()["results"]), 1)  # default view = open + acknowledged
        self.assertEqual(len(self.api.get(f"{API}/actions/?status=open").json()["results"]), 0)

    def test_resolve_and_filters(self):
        b = self.booking("pending", urgency=2)
        c = self.booking("pending", urgency=1)
        self.api.post(f"{API}/actions/resolve/", {"key": f"unassigned:{b.id}"}, format="json")
        r = self.api.get(f"{API}/actions/?status=resolved").json()
        self.assertEqual([x["key"] for x in r["results"]], [f"unassigned:{b.id}"])
        self.assertEqual([x["key"] for x in self.api.get(f"{API}/actions/").json()["results"]], [f"unassigned:{c.id}"])
        self.assertEqual(len(self.api.get(f"{API}/actions/?severity=low").json()["results"]), 0)
        self.assertEqual(len(self.api.get(f"{API}/actions/?type=urgent_unassigned&status=all").json()["results"]), 2)
        self.assertEqual(self.api.get(f"{API}/actions/?severity=bogus").status_code, 400)

    def test_snooze_hides_then_expires(self):
        b = self.booking("pending", urgency=2)
        key = f"unassigned:{b.id}"
        self.assertEqual(self.api.post(f"{API}/actions/snooze/", {"key": key, "hours": 4}, format="json").status_code, 200)
        self.assertEqual(self.api.get(f"{API}/actions/").json()["results"], [])
        listed = actions.list_alerts(self.manager, now=timezone.now() + timedelta(hours=5))["results"]
        self.assertEqual([a["status"] for a in listed], ["open"])
        self.assertEqual(self.api.post(f"{API}/actions/snooze/", {"key": key}, format="json").status_code, 400)

    def test_auto_clear_and_recurrence_resets_decision(self):
        t = self.fleet["tractor"]
        Equipment.objects.filter(pk=t.pk).update(engine_hours=D("530"), next_service_hours=D("500"))
        key = f"maintenance:{t.id}"
        self.api.post(f"{API}/actions/resolve/", {"key": key, "note": "will do"}, format="json")
        Equipment.objects.filter(pk=t.pk).update(next_service_hours=D("1000"))  # serviced
        self.assertIsNone(self.find(key))
        self.assertIsNotNone(AlertState.objects.get(key=key).cleared_at)
        Equipment.objects.filter(pk=t.pk).update(engine_hours=D("1040"))  # next cycle: overdue again
        self.assertEqual(self.find(key)["status"], "open")
        self.assertIsNone(AlertState.objects.get(key=key).cleared_at)

    def test_acting_on_a_cleared_alert_is_404(self):
        res = self.api.post(f"{API}/actions/acknowledge/", {"key": "maintenance:99999"}, format="json")
        self.assertEqual(res.status_code, 404)
        self.assertEqual(res.json()["error"]["code"], "alert_not_found")

    def _with_broken_low_stock(self):
        gens = [(n, (lambda ctx: 1 / 0) if n == "low_stock" else f) for n, f in actions.GENERATORS]
        return mock.patch.object(actions, "GENERATORS", gens)

    def test_one_failing_source_only_drops_its_own_alerts(self):
        b = self.booking("pending", urgency=2)
        with self._with_broken_low_stock():
            data = actions.list_alerts(self.manager, status="all")
        self.assertIn("low_stock", data["warnings"])
        self.assertTrue(any(a["key"] == f"unassigned:{b.id}" for a in data["results"]))
        self.assertEqual(self.api.get(f"{API}/actions/").status_code, 200)

    def test_failed_source_does_not_clear_existing_decisions(self):
        from fleet.models import SparePart
        p = SparePart.objects.create(name="Belt", sku="B1", stock=0, min_stock=1)
        self.api.post(f"{API}/actions/acknowledge/", {"key": f"part:{p.id}"}, format="json")
        with self._with_broken_low_stock():
            actions.list_alerts(self.manager, status="all")
        self.assertIsNone(AlertState.objects.get(key=f"part:{p.id}").cleared_at)

    # ---- permissions
    def test_operator_sees_only_involved_operational_alerts_without_money(self):
        op = self.fleet["operator"]
        Operator.objects.filter(pk=op.pk).update(user=self.op_user)
        mine = self.booking("scheduled")
        self.reserve(mine, operator=op, start=at(1, 8))
        self.reserve(mine, equipment=self.fleet["tractor"], start=at(1, 8))
        Equipment.objects.filter(pk=self.fleet["tractor"].pk).update(engine_hours=D("530"), next_service_hours=D("500"))
        Equipment.objects.create(code="TR-O", name="Other", category="tractor", engine_hours=D("600"), next_service_hours=D("500"))
        self.booking("pending", urgency=2)  # manager-only alert
        _, inv = self.job([self.fleet["combine"]], total="5000.00")
        Invoice.objects.filter(pk=inv.pk).update(due_date=timezone.localdate() - timedelta(days=45))
        c = APIClient()
        c.force_authenticate(self.op_user)
        data = c.get(f"{API}/actions/").json()
        keys = [a["key"] for a in data["results"]]
        self.assertEqual(keys, [f"maintenance:{self.fleet['tractor'].id}"])  # not the other machine, not unassigned, not dues
        self.assertNotIn("₹", str(data))
        self.assertEqual(c.get(f"{API}/actions/summary/").json()["open"], 1)
        for path in ("acknowledge", "resolve", "snooze", "reopen"):
            self.assertEqual(c.post(f"{API}/actions/{path}/", {"key": keys[0], "hours": 2}, format="json").status_code, 403)

    def test_operator_without_profile_sees_nothing(self):
        self.booking("pending", urgency=2)
        c = APIClient()
        c.force_authenticate(self.op_user)
        self.assertEqual(c.get(f"{API}/actions/").json()["results"], [])

    def test_unauthenticated_is_rejected(self):
        self.assertEqual(APIClient().get(f"{API}/actions/").status_code, 401)
