from decimal import Decimal as D

from django.test import TestCase
from rest_framework.test import APIClient

from bookings import services as booking_services
from config.testing import book, make_farmer, make_fleet, make_services, make_users
from crm.models import BookingRequest
from equipment.models import Operator
from finance.models import Invoice
from scheduling import scheduler
from toolrental.models import ToolUnit


class SearchTests(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.manager, cls.op_user = make_users()
        cls.farmer = make_farmer(phone="9811122233", name="Ramesh Patidar")
        cls.other_farmer = make_farmer(phone="9822233344", name="Suresh Chouhan")
        cls.svc = make_services()
        cls.fleet = make_fleet()
        cls.fleet["operator"].user = cls.op_user
        cls.fleet["operator"].save()
        cls.mine = book(cls.farmer, cls.svc["seed"], 4)
        scheduler.allocate_booking(cls.mine)
        cls.not_mine = book(cls.other_farmer, cls.svc["tools"], 1)   # small tool job: no operator reservation
        cls.invoice = None
        ToolUnit.objects.create(code="SPR-09", kind="sprayer", name="Battery sprayer")
        BookingRequest.objects.create(caller_name="Kailash", phone="9000011111")

    def get(self, user, q):
        c = APIClient()
        c.force_authenticate(user)
        res = c.get("/api/v1/search/", {"q": q})
        self.assertEqual(res.status_code, 200)
        return res.json()

    def keys(self, data):
        return {g["key"] for g in data["groups"]}

    def test_requires_login(self):
        self.assertEqual(APIClient().get("/api/v1/search/?q=ram").status_code, 401)

    def test_short_query_returns_nothing(self):
        data = self.get(self.manager, "r")
        self.assertEqual((data["total"], data["groups"]), (0, []))

    def test_manager_finds_farmer_by_name_and_phone_with_deep_link(self):
        for q in ("ramesh", "98111"):
            data = self.get(self.manager, q)
            farmers = next(g for g in data["groups"] if g["key"] == "farmers")
            self.assertEqual(farmers["items"][0]["title"], "Ramesh Patidar")
            self.assertEqual(farmers["items"][0]["link"], f"/farmers/{self.farmer.id}")

    def test_manager_finds_booking_by_reference_equipment_tool_request(self):
        data = self.get(self.manager, self.mine.reference)
        b = next(g for g in data["groups"] if g["key"] == "bookings")
        self.assertEqual(b["items"][0]["title"], self.mine.reference)
        self.assertEqual(b["items"][0]["link"], f"/bookings?booking={self.mine.id}")
        self.assertIn("equipment", self.keys(self.get(self.manager, "TR-T1")))
        self.assertIn("tools", self.keys(self.get(self.manager, "spr-09")))
        self.assertIn("requests", self.keys(self.get(self.manager, "9000011")))

    def test_manager_finds_invoice_by_reference(self):
        booking_services.start_booking(self.mine, meter_start=D("1"))
        booking_services.complete_booking(self.mine, actual_quantity=D("4"), actual_start=self.mine.scheduled_start,
                                          actual_end=self.mine.scheduled_end, meter_start=D("1"), meter_end=D("3"))
        inv = Invoice.objects.get(booking=self.mine)
        data = self.get(self.manager, inv.reference)
        g = next(g for g in data["groups"] if g["key"] == "invoices")
        self.assertEqual(g["items"][0]["link"], f"/billing?invoice={inv.id}")
        # the operator must not get invoices, even by exact reference
        self.assertNotIn("invoices", self.keys(self.get(self.op_user, inv.reference)))

    def test_operator_gets_no_money_or_farmer_groups(self):
        for q in ("Ramesh", "98111", "Suresh", "Kailash", "ramesh patidar"):
            data = self.get(self.op_user, q)
            self.assertFalse(self.keys(data) & {"farmers", "invoices", "rentals", "requests", "operators"}, q)

    def test_operator_only_sees_own_jobs(self):
        self.assertIn("bookings", self.keys(self.get(self.op_user, self.mine.reference)))
        self.assertNotIn("bookings", self.keys(self.get(self.op_user, self.not_mine.reference)))
        # operator searching by farmer name must not reach a booking through the farmer
        self.assertNotIn("bookings", self.keys(self.get(self.op_user, "Ramesh")))

    def test_operator_can_find_machines_and_tools(self):
        self.assertIn("equipment", self.keys(self.get(self.op_user, "TR-T1")))
        self.assertIn("tools", self.keys(self.get(self.op_user, "SPR-09")))

    def test_operator_without_profile_gets_no_bookings(self):
        from accounts.models import User

        u = User.objects.create_user("op2", password="x12345678!", role="operator")
        self.assertNotIn("bookings", self.keys(self.get(u, self.mine.reference)))

    def test_limit_is_applied_per_group(self):
        for i in range(8):
            make_farmer(phone=f"97000000{i:02d}", name=f"Zed Farmer {i}")
        data = self.get(self.manager, "Zed Farmer")
        self.assertEqual(len(next(g for g in data["groups"] if g["key"] == "farmers")["items"]), 5)
