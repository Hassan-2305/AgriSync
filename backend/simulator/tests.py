import re
from decimal import Decimal as D

from django.test import TestCase
from rest_framework.test import APIClient

from accounts.models import User
from bookings.models import Service
from equipment.models import Equipment, Operator
from farmers.models import Village
from weather.models import WeatherRule

from . import core
from .models import SimulationRun

URL = "/api/v1/simulator/"
VILLAGES = [("Betma", 22.69, 75.60), ("Hatod", 22.83, 75.73), ("Rau", 22.65, 75.80), ("Simrol", 22.55, 75.90), ("Banganga", 22.75, 75.95)]


def build_world():
    """A small fleet that mirrors the problem statement: 8 tractors, 5 compatible seed drills, rotavators, 2 combines, 10 operators."""
    for name, lat, lon in VILLAGES:
        Village.objects.create(name=name, latitude=D(str(lat)), longitude=D(str(lon)), distance_km=D("10"))
    def svc(code, name, unit, price, cats, skill, rate=None):
        Service.objects.create(code=code, name=name, billing_unit=unit, unit_price=D(price), required_categories=cats, operator_skill=skill, acres_per_hour=rate)
    svc("seed-drilling", "Seed Drill", "acre", 900, ["tractor", "seed_drill"], "seed_drill", D("2"))
    svc("combine-harvesting", "Combine Harvester", "acre", 2000, ["combine_harvester"], "combine_harvester", D("1.5"))
    svc("tractor-rotavator", "Tractor + Rotavator", "hour", 1000, ["tractor", "rotavator"], "tractor")
    svc("small-tools", "Small Tools", "day", 300, ["small_tool"], "")
    tractors = [Equipment.objects.create(code=f"TR-0{i}", name=f"Tractor {i}", category="tractor", engine_hours=D("100"), next_service_hours=D("900")) for i in range(1, 9)]
    for i in range(1, 6):
        d = Equipment.objects.create(code=f"SD-0{i}", name=f"Seed drill {i}", category="seed_drill")
        d.compatible_tractors.set(tractors)
    for i in range(1, 4):
        r = Equipment.objects.create(code=f"RT-0{i}", name=f"Rotavator {i}", category="rotavator")
        r.compatible_tractors.set(tractors)
    Equipment.objects.create(code="HC-01", name="Combine 1", category="combine_harvester", engine_hours=D("10"), next_service_hours=D("900"))
    Equipment.objects.create(code="HC-02", name="Combine 2", category="combine_harvester", engine_hours=D("10"), next_service_hours=D("900"))
    for i in range(10):
        Operator.objects.create(name=f"Operator {i:02d}", skills=["tractor", "seed_drill", "combine_harvester"], shift_start="06:00", shift_end="18:00")
    WeatherRule.objects.create(crop="soybean", accumulation_days=7, rainfall_threshold_mm=D("100"))


class SimulatorBase(TestCase):
    @classmethod
    def setUpTestData(cls):
        build_world()
        cls.manager = User.objects.create_user("mgr", password="pw12345!", role="manager")
        cls.operator = User.objects.create_user("op", password="pw12345!", role="operator")

    def setUp(self):
        self.api = APIClient()
        self.api.force_authenticate(self.manager)

    def run_scn(self, key, params=None):
        r = self.api.post(URL + "run/", {"scenario": key, "params": params or {}}, format="json")
        self.assertIn(r.status_code, (200, 201), r.content)
        return r.json()


class IsolationAndScenarios(SimulatorBase):
    KEYS = ["monsoon_surge", "machine_breakdown", "operator_shortage", "damaged_overdue_tool", "field_work_dispute", "harvest_payments"]

    def test_every_scenario_runs_and_leaves_live_data_untouched(self):
        for key in self.KEYS:
            before = core.live_counts()
            digest = core.equipment_digest()
            body = self.run_scn(key)
            self.assertEqual(body["status"], "completed", f"{key}: {body['error']}")
            self.assertTrue(body["simulated"])
            self.assertIn("SIMULATED", body["banner"])
            self.assertEqual(core.live_counts(), before, f"{key} changed live row counts")
            self.assertEqual(core.equipment_digest(), digest, f"{key} changed equipment")
            self.assertTrue(body["isolation"]["identical"], key)
            self.assertTrue(body["timeline"] and body["narrative"] and body["metrics_before"] and body["metrics_after"], key)

    def test_determinism(self):
        for key in ("monsoon_surge", "operator_shortage"):
            a, b = self.run_scn(key, {"seed": 7}), self.run_scn(key, {"seed": 7})
            norm = lambda lines: [re.sub(r"(BK|INV|BRK)-\d+", r"\1-#", x) for x in lines]  # references come from DB sequences, which never roll back
            self.assertEqual(norm(a["narrative"]), norm(b["narrative"]))
            self.assertEqual(a["metrics_after"], b["metrics_after"])
            self.assertEqual(a["seed"], 7)

    def test_monsoon_capacity_removal_creates_unresolved(self):
        full = self.run_scn("monsoon_surge", {"operators_on_leave": 0, "farmers": 20})
        starved = self.run_scn("monsoon_surge", {"operators_on_leave": 0, "farmers": 20, "drills_unavailable": 4, "tractors_unavailable": 4})
        self.assertGreater(starved["metrics_after"]["unresolved"], full["metrics_after"]["unresolved"])
        self.assertGreater(starved["metrics_after"]["unresolved"], 0)

    def test_breakdown_without_spare_does_not_invent_a_replacement(self):
        # no spare combine: the only other combine is switched out of service in the live fleet
        Equipment.objects.filter(code="HC-02").update(status="maintenance")
        body = self.run_scn("machine_breakdown", {"spare_available": False})
        self.assertEqual(body["status"], "completed", body["error"])
        self.assertEqual(body["metrics_after"]["jobs_recovered"], 0)
        self.assertGreater(body["metrics_after"]["jobs_unresolved"], 0)
        self.assertEqual(Equipment.objects.get(code="HC-02").status, "maintenance")

    def test_tool_settlement_numbers_come_from_the_policy(self):
        body = self.run_scn("damaged_overdue_tool", {"days_late": 3, "damage_amount": 400})
        s = body["result"]["settlement"]
        self.assertEqual(D(str(s["late_days"])), 3)
        self.assertEqual(D(str(s["damage_charge"])), D("400"))
        self.assertEqual(D(str(s["total_charges"])), D(str(s["rental_charge"])) + D(str(s["late_charge"])) + D("400"))
        none = self.run_scn("damaged_overdue_tool", {"days_late": 0, "damage_amount": 0})
        self.assertEqual(D(str(none["result"]["settlement"]["late_charge"])), 0)

    def test_dispute_is_held_then_billed_on_verified_area_only(self):
        body = self.run_scn("field_work_dispute", {"mapped_acres": 7, "recorded_acres": 9.5, "approve_basis": "mapped"})
        a = body["result"]["jobs"]["area_dispute"]
        self.assertTrue(a["before_verification"]["needs_review"])
        self.assertFalse(a["invoice_existed_before_verification"])
        self.assertEqual(a["after_verification"]["status"], "verified")
        self.assertTrue(body["result"]["excluded"])
        agree = self.run_scn("field_work_dispute", {"mapped_acres": 9.5, "recorded_acres": 9.5})
        self.assertFalse(agree["result"]["jobs"]["area_dispute"]["before_verification"]["needs_review"])

    def test_payments_totals_reconcile(self):
        body = self.run_scn("harvest_payments")
        t = body["result"]["totals"]
        self.assertEqual(D(str(t["billed"])) - D(str(t["collected"])), D(str(t["outstanding"])))
        paid_sum = sum(D(str(f["paid"])) for f in body["result"]["farmers"])
        self.assertEqual(paid_sum, D(str(t["collected"])))
        zero = self.run_scn("harvest_payments", {"pay_percent": 0, "some_pay_nothing": True})
        self.assertLess(zero["metrics_after"]["collection_rate_pct"], 30)


class ApiContract(SimulatorBase):
    def test_manager_only(self):
        op = APIClient()
        op.force_authenticate(self.operator)
        for method, path in (("get", "scenarios/"), ("get", "runs/"), ("post", "reset/")):
            self.assertEqual(getattr(op, method)(URL + path).status_code, 403, path)
        self.assertEqual(op.post(URL + "run/", {"scenario": "damaged_overdue_tool"}, format="json").status_code, 403)
        self.assertEqual(APIClient().get(URL + "scenarios/").status_code, 401)

    def test_catalogue_lists_six_with_seed_param(self):
        data = self.api.get(URL + "scenarios/").json()
        self.assertEqual(len(data["scenarios"]), 6)
        for s in data["scenarios"]:
            self.assertIn("seed", [p["key"] for p in s["params"]])

    def test_unknown_scenario_and_bad_params(self):
        self.assertEqual(self.api.post(URL + "run/", {"scenario": "nope"}, format="json").status_code, 404)
        r = self.api.post(URL + "run/", {"scenario": "damaged_overdue_tool", "params": {"days_late": 9999}}, format="json")
        self.assertEqual(r.status_code, 400)
        self.assertEqual(SimulationRun.objects.count(), 0)

    def test_history_detail_delete_and_reset(self):
        a = self.run_scn("damaged_overdue_tool")
        self.run_scn("damaged_overdue_tool", {"days_late": 1})
        self.assertEqual(len(self.api.get(URL + "runs/").json()), 2)
        self.assertEqual(self.api.get(f"{URL}runs/{a['id']}/").json()["result"], a["result"])
        self.assertEqual(self.api.delete(f"{URL}runs/{a['id']}/").status_code, 204)
        self.assertEqual(self.api.post(URL + "reset/").json()["deleted"], 1)
        self.assertEqual(SimulationRun.objects.count(), 0)

    def test_failure_is_recorded_not_raised(self):
        Equipment.objects.filter(category="combine_harvester").delete()
        body = self.run_scn("machine_breakdown")
        self.assertEqual(body["status"], "failed")
        self.assertTrue(body["error"])
        self.assertTrue(body["isolation"]["identical"])
