from decimal import Decimal as D

from django.db import IntegrityError, transaction
from django.test import TestCase
from rest_framework.test import APIClient

from bookings import services as booking_services
from config.testing import book, make_farmer, make_fleet, make_services, make_users
from finance.models import Invoice, Payment
from finance.services import record_payment
from scheduling import scheduler


class PaymentTests(TestCase):
    def setUp(self):
        manager, _ = make_users()
        self.client = APIClient()
        self.client.force_authenticate(manager)
        farmer, svc, _fleet = make_farmer(), make_services(), make_fleet()
        booking = book(farmer, svc["seed"], 6)
        scheduler.allocate_booking(booking)
        booking_services.start_booking(booking)
        booking_services.complete_booking(booking, actual_quantity=D("6"))  # 6 x 900 = 5400
        self.invoice = Invoice.objects.get(booking=booking)

    def pay(self, amount, method="cash"):
        return self.client.post(f"/api/v1/invoices/{self.invoice.id}/payments/", {"amount": amount, "method": method}, format="json")

    def test_partial_then_full_payment(self):
        self.assertEqual(self.pay("2000").status_code, 201)
        self.invoice.refresh_from_db()
        self.assertEqual((self.invoice.status, self.invoice.amount_paid, self.invoice.outstanding), ("partial", D("2000"), D("3400")))
        self.assertEqual(self.pay("3400", "upi").status_code, 201)
        self.invoice.refresh_from_db()
        self.assertEqual((self.invoice.status, self.invoice.outstanding), ("paid", D("0")))
        self.assertEqual(Payment.objects.filter(invoice=self.invoice).count(), 2)

    def test_overpayment_and_non_positive_amounts_are_rejected(self):
        self.assertEqual(self.pay("5400.01").status_code, 400)
        self.assertEqual(self.pay("0").status_code, 400)
        self.assertEqual(self.pay("-5").status_code, 400)
        self.assertEqual(Payment.objects.count(), 0)

    def test_cannot_pay_a_settled_invoice_again(self):
        self.pay("5400")
        self.assertEqual(self.pay("1").status_code, 400)

    def test_database_constraints_back_up_the_service_layer(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            Invoice.objects.filter(pk=self.invoice.pk).update(amount_paid=D("99999"))  # direct write bypassing services
        with self.assertRaises(IntegrityError), transaction.atomic():
            Payment.objects.create(invoice=self.invoice, amount=D("-1"), method="cash", paid_at=self.invoice.created_at)

    def test_dashboard_separates_invoiced_from_collected(self):
        self.pay("2000")
        finance = self.client.get("/api/v1/dashboard/").json()["finance"]
        self.assertEqual((finance["invoiced"], finance["collected"], finance["outstanding"]), (5400.0, 2000.0, 3400.0))
