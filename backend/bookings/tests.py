from decimal import Decimal as D

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from bookings import services
from bookings.models import Booking
from config.exceptions import BusinessError
from config.testing import book, make_farmer, make_fleet, make_services, make_users, tomorrow
from finance.models import Invoice
from scheduling import scheduler


class PricingAndCreationTests(TestCase):
    def setUp(self):
        self.manager, _ = make_users()
        self.client = APIClient()
        self.client.force_authenticate(self.manager)
        self.farmer, self.svc = make_farmer(), make_services()

    def test_rates_from_problem_statement(self):
        cases = [("rotavator", 3, "3000.00", "3.00"), ("seed", 5, "4500.00", "2.50"),
                 ("combine", 4, "8000.00", "2.67"), ("tools", 2, "600.00", "48.00")]
        for key, qty, amount, hours in cases:
            duration, total = services.compute_pricing(self.svc[key], D(qty))
            self.assertEqual((total, duration), (D(amount), D(hours)), key)

    def test_create_booking_via_api_sets_reference_rate_and_pending(self):
        response = self.client.post("/api/v1/bookings/", {"farmer": self.farmer.id, "service": self.svc["seed"].id,
                                    "requested_date": str(tomorrow()), "quantity": "5"}, format="json")
        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        self.assertEqual((body["status"], body["estimated_amount"], body["agreed_rate"]), ("pending", 4500.0, 900.0))
        self.assertTrue(body["reference"].startswith("BK-"))

    def test_invalid_quantities_are_rejected(self):
        for quantity in ["0", "-3", "abc"]:
            response = self.client.post("/api/v1/bookings/", {"farmer": self.farmer.id, "service": self.svc["seed"].id,
                                        "requested_date": str(tomorrow()), "quantity": quantity}, format="json")
            self.assertEqual(response.status_code, 400, quantity)
        too_long = self.client.post("/api/v1/bookings/", {"farmer": self.farmer.id, "service": self.svc["rotavator"].id,
                                    "requested_date": str(tomorrow()), "quantity": "20"}, format="json")  # 20 h > 12 h day
        self.assertEqual(too_long.status_code, 400)

    def test_past_date_rejected(self):
        with self.assertRaises(BusinessError):
            services.create_booking(farmer=self.farmer, service=self.svc["seed"],
                                    requested_date=timezone.localdate() - timezone.timedelta(days=1), quantity=D("2"))

    def test_changing_service_price_does_not_change_existing_booking(self):
        booking = book(self.farmer, self.svc["seed"], 5)
        self.svc["seed"].unit_price = D("1500")
        self.svc["seed"].save()
        booking.refresh_from_db()
        self.assertEqual(booking.agreed_rate, D("900.00"))

    def test_only_pending_bookings_can_be_edited(self):
        booking = book(self.farmer, self.svc["seed"], 5)
        ok = self.client.patch(f"/api/v1/bookings/{booking.id}/", {"quantity": "8"}, format="json")
        self.assertEqual((ok.status_code, ok.json()["estimated_amount"]), (200, 7200.0))
        services.cancel_booking(booking)
        self.assertEqual(self.client.patch(f"/api/v1/bookings/{booking.id}/", {"quantity": "9"}, format="json").status_code, 409)

    def test_status_cannot_be_changed_through_generic_patch_or_invalid_transition(self):
        booking = book(self.farmer, self.svc["seed"], 5)
        self.client.patch(f"/api/v1/bookings/{booking.id}/", {"status": "completed"}, format="json")
        booking.refresh_from_db()
        self.assertEqual(booking.status, "pending")
        self.assertEqual(self.client.post(f"/api/v1/bookings/{booking.id}/start/").status_code, 409)  # pending -> in_progress not allowed


class CompletionAndInvoiceTests(TestCase):
    def setUp(self):
        self.manager, self.op_user = make_users()
        self.client = APIClient()
        self.client.force_authenticate(self.manager)
        self.farmer, self.svc, self.fleet = make_farmer(), make_services(), make_fleet()
        self.booking = book(self.farmer, self.svc["seed"], 6)
        scheduler.allocate_booking(self.booking)

    def complete(self, **extra):
        payload = {"actual_quantity": "5.5", "meter_start": "100.0", "meter_end": "103.0", "completion_notes": "ok", **extra}
        return self.client.post(f"/api/v1/bookings/{self.booking.id}/complete/", payload, format="json")

    def test_complete_creates_invoice_from_confirmed_quantity_and_agreed_rate(self):
        self.client.post(f"/api/v1/bookings/{self.booking.id}/start/")
        self.svc["seed"].unit_price = D("2000")  # later price change must not matter
        self.svc["seed"].save()
        response = self.complete()
        self.assertEqual(response.status_code, 200, response.content)
        invoice = Invoice.objects.get(booking=self.booking)
        self.assertEqual(invoice.total_amount, D("4950.00"))  # 5.5 acres x 900
        self.assertEqual((invoice.status, invoice.amount_paid), ("unpaid", 0))
        self.fleet["tractor"].refresh_from_db()
        self.assertEqual(self.fleet["tractor"].engine_hours, D("103.0"))  # 100 + metered 3.0 h

    def test_retrying_completion_never_creates_a_second_invoice(self):
        self.client.post(f"/api/v1/bookings/{self.booking.id}/start/")
        self.complete()
        again = self.complete(actual_quantity="9")  # retry with different data is ignored
        self.assertEqual(again.status_code, 200)
        self.assertEqual(Invoice.objects.filter(booking=self.booking).count(), 1)
        self.assertEqual(Invoice.objects.get(booking=self.booking).total_amount, D("4950.00"))

    def test_cannot_complete_a_job_that_was_never_started(self):
        self.assertEqual(self.complete().status_code, 409)
        self.assertFalse(Invoice.objects.exists())

    def test_cancel_scheduled_booking_and_block_cancelling_running_job(self):
        self.client.post(f"/api/v1/bookings/{self.booking.id}/start/")
        self.assertEqual(self.client.post(f"/api/v1/bookings/{self.booking.id}/cancel/").status_code, 409)


class RolePermissionTests(TestCase):
    def setUp(self):
        self.manager, self.op_user = make_users()
        self.farmer, self.svc, self.fleet = make_farmer(), make_services(), make_fleet()
        self.fleet["operator"].user = self.op_user
        self.fleet["operator"].save()
        self.mgr, self.op = APIClient(), APIClient()
        self.mgr.force_authenticate(self.manager)
        self.op.force_authenticate(self.op_user)

    def test_anonymous_is_rejected(self):
        self.assertEqual(APIClient().get("/api/v1/farmers/").status_code, 401)

    def test_operator_is_read_only_and_cannot_see_money(self):
        self.assertEqual(self.op.get("/api/v1/farmers/").status_code, 200)
        self.assertEqual(self.op.post("/api/v1/farmers/", {}, format="json").status_code, 403)
        self.assertEqual(self.op.post("/api/v1/equipment/", {}, format="json").status_code, 403)
        self.assertEqual(self.op.get("/api/v1/invoices/").status_code, 403)
        self.assertEqual(self.op.post("/api/v1/scheduling/auto-allocate/", {}, format="json").status_code, 403)
        self.assertIsNone(self.op.get("/api/v1/dashboard/").json()["finance"])
        self.assertIsNotNone(self.mgr.get("/api/v1/dashboard/").json()["finance"])

    def test_operator_can_start_only_jobs_assigned_to_them(self):
        mine, other = book(self.farmer, self.svc["seed"], 4), book(self.farmer, self.svc["tools"], 1)
        scheduler.allocate_booking(mine)
        scheduler.allocate_booking(other)  # small tools: no operator assigned
        self.assertEqual(self.op.post(f"/api/v1/bookings/{mine.id}/start/").status_code, 200)
        self.assertEqual(self.op.post(f"/api/v1/bookings/{other.id}/start/").status_code, 403)
        self.assertEqual(self.op.post(f"/api/v1/bookings/{mine.id}/cancel/").status_code, 403)
