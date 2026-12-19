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


# ===================================================================== V2: khata, adjustments, wages, assets
import threading
from datetime import date, timedelta

from django.db import connection
from django.test import TransactionTestCase
from django.utils import timezone

from accounts.models import User
from config.exceptions import BusinessError
from finance import assets, khata, payroll, services
from finance.models import CreditNote, EmiPayment, EquipmentAsset, FinanceSetting, PayPeriod, WageEntry


def completed_job(farmer, svc, qty=6, hours=4, start=None):
    """Schedule + complete one job so it has an operator reservation, real start/end and an invoice."""
    booking = book(farmer, svc, qty)
    scheduler.allocate_booking(booking)
    booking_services.start_booking(booking)
    start = start or timezone.now().replace(hour=6, minute=0, second=0, microsecond=0) - timedelta(days=1)
    booking_services.complete_booking(booking, actual_quantity=D(str(qty)), actual_start=start, actual_end=start + timedelta(hours=hours))
    return booking


class V2Base(TestCase):
    def setUp(self):
        self.manager, self.op_user = make_users()
        self.client = APIClient()
        self.client.force_authenticate(self.manager)
        self.farmer, self.svc, self.fleet = make_farmer(), make_services(), make_fleet()
        self.booking = completed_job(self.farmer, self.svc["seed"])  # 6 x 900 = 5400
        self.invoice = Invoice.objects.get(booking=self.booking)


class KhataLedgerTests(V2Base):
    def test_khata_list_endpoint_shows_owing_farmer_with_outstanding(self):
        r = self.client.get("/api/v1/finance/khata/")
        self.assertEqual(r.status_code, 200, r.content[:300])
        rows = r.json().get("results", r.json())
        rows = rows.get("farmers", rows) if isinstance(rows, dict) else rows
        mine = next(x for x in rows if x["id"] == self.farmer.id)
        self.assertEqual(float(mine["outstanding"]), 5400.0)

    def test_running_balance_and_credit_note_and_due_date(self):
        self.assertEqual(self.invoice.due_date, timezone.localdate() + timedelta(days=30))
        self.assertEqual(self.invoice.tax_amount, D("0"))
        services.record_payment(self.invoice, amount=D("2000"), method="upi", reference="UTR123")
        services.add_credit_note(self.invoice, amount=D("400"), reason="Rain delay goodwill", user=self.manager)
        led = khata.ledger(self.farmer)
        self.assertEqual([e["type"] for e in led["entries"]], ["invoice", "payment", "credit_note"])
        self.assertEqual([e["balance"] for e in led["entries"]], [D("5400.00"), D("3400.00"), D("3000.00")])
        self.assertEqual(led["balance"], D("3000.00"))
        self.invoice.refresh_from_db()
        self.assertEqual((self.invoice.total_amount, self.invoice.outstanding), (D("5000.00"), D("3000.00")))  # original base untouched
        self.assertEqual(self.invoice.base_amount, D("5400.00"))

    def test_credit_note_is_immutable_and_capped(self):
        note = services.add_credit_note(self.invoice, amount=D("100"), reason="Correction", user=self.manager)
        note.amount = D("1")
        with self.assertRaises(ValueError):
            note.save()
        with self.assertRaises(ValueError):
            note.delete()
        with self.assertRaises(BusinessError):
            services.add_credit_note(self.invoice, amount=D("99999"), reason="too big", user=self.manager)
        with self.assertRaises(BusinessError):
            services.add_credit_note(self.invoice, amount=D("5"), reason="  ", user=self.manager)
        self.assertEqual(CreditNote.objects.count(), 1)

    def test_extra_charge_and_discount_keep_total_consistent(self):
        services.add_invoice_line(self.invoice, kind="charge", description="Extra labour", amount=D("300"), reason="Stuck tractor pull-out", user=self.manager)
        services.add_invoice_line(self.invoice, kind="discount", description="Group rate", amount=D("200"), reason="Village group", user=self.manager)
        self.invoice.refresh_from_db()
        self.assertEqual(self.invoice.total_amount, D("5500.00"))

    def test_tax_is_configurable_and_default_zero(self):
        from finance.models import TaxConfig
        TaxConfig.objects.create(service=self.svc["rotavator"], rate=D("18"), note="Configured")
        b = completed_job(self.farmer, self.svc["rotavator"], qty=2, hours=2, start=timezone.now() - timedelta(days=3))
        inv = Invoice.objects.get(booking=b)
        self.assertEqual((inv.tax_amount, inv.total_amount), (D("360.00"), D("2360.00")))

    def test_overdue_and_deferred_terms(self):
        Invoice.objects.filter(pk=self.invoice.pk).update(due_date=timezone.localdate() - timedelta(days=2))
        self.assertEqual(khata.farmer_summary(self.farmer)["overdue_amount"], D("5400.00"))
        services.set_payment_terms(self.invoice, deferred_until_harvest=True)
        self.invoice.refresh_from_db()
        self.assertEqual(self.invoice.expected_payment_date, timezone.localdate() + timedelta(days=FinanceSetting.get().harvest_deferral_days))
        self.assertEqual(self.invoice.due_date, self.invoice.expected_payment_date)
        self.assertEqual(khata.farmer_summary(self.farmer)["overdue_amount"], D("0.00"))

    def test_village_dues_and_reminder_draft(self):
        rows = khata.village_dues()
        self.assertEqual((rows[0]["village"], rows[0]["outstanding"]), ("Sanwer", D("5400.00")))
        draft = khata.reminder_drafts(self.farmer)
        self.assertTrue(draft["draft"])
        self.assertIn("5,400", draft["english"]["text"])
        self.assertIn("बकाया", draft["hindi"]["text"])
        self.assertIn("wa.me/919876543210", draft["hindi"]["wa_link"])

    def test_statement_json_and_endpoints(self):
        r = self.client.get(f"/api/v1/finance/khata/{self.farmer.id}/statement/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["jobs"][0]["quantity"], 6.0)
        self.assertEqual(r.json()["ledger"]["closing_balance"], 5400.0)
        r = self.client.post(f"/api/v1/finance/khata/{self.farmer.id}/reminder/", {"language": "hi"}, format="json")
        self.assertEqual(r.status_code, 201)
        detail = self.client.get(f"/api/v1/finance/khata/{self.farmer.id}/").json()
        self.assertEqual(len(detail["reminders"]), 1)

    def test_payment_idempotency_overpayment_and_fifo(self):
        url = f"/api/v1/invoices/{self.invoice.id}/payments/"
        body = {"amount": "1000", "method": "upi", "reference": "UTR9", "idempotency_key": "abc-1"}
        self.assertEqual(self.client.post(url, body, format="json").status_code, 201)
        again = self.client.post(url, body, format="json")
        self.assertEqual((again.status_code, again.json()["replayed"]), (200, True))
        self.assertEqual(Payment.objects.filter(invoice=self.invoice).count(), 1)
        self.assertEqual(self.client.post(url, {"amount": "99999", "method": "cash"}, format="json").status_code, 400)
        # farmer-level payment is applied oldest invoice first and cannot exceed total dues
        b2 = completed_job(self.farmer, self.svc["rotavator"], qty=2, hours=2, start=timezone.now() - timedelta(days=3))
        r = self.client.post(f"/api/v1/finance/khata/{self.farmer.id}/payments/", {"amount": "5000", "method": "cash", "idempotency_key": "k2"}, format="json")
        self.assertEqual(r.status_code, 201)
        self.assertEqual(sum(a["amount"] for a in r.json()["applied"]), 5000.0)
        self.assertEqual(self.client.post(f"/api/v1/finance/khata/{self.farmer.id}/payments/", {"amount": "5000", "method": "cash", "idempotency_key": "k2"}, format="json").json()["replayed"], True)
        self.assertEqual(self.client.post(f"/api/v1/finance/khata/{self.farmer.id}/payments/", {"amount": "99999", "method": "cash"}, format="json").status_code, 400)
        self.assertEqual(khata.farmer_summary(self.farmer)["balance"], D("5400") - D("1000") + D("2000") - D("5000"))

    def test_toolrental_ledger_rows_are_merged_when_module_provides_them(self):
        import sys, types
        mod = types.ModuleType("toolrental.services")
        mod.ledger_entries = lambda farmer: [{"date": date.today(), "type": "late_fee", "ref": "TR-1", "debit": D("150"), "credit": D("0"), "description": "Late days"}]
        sys.modules["toolrental.services"] = mod
        try:
            import toolrental
            toolrental.services = mod
            self.assertEqual(khata.ledger(self.farmer)["balance"], D("5550.00"))
        finally:
            del sys.modules["toolrental.services"]
            if hasattr(toolrental, "services"):
                del toolrental.services


class FinancePermissionTests(V2Base):
    def test_operator_gets_403_everywhere(self):
        c = APIClient()
        c.force_authenticate(self.op_user)
        gets = [
            "/api/v1/invoices/", f"/api/v1/invoices/{self.invoice.id}/", "/api/v1/invoices/summary/", "/api/v1/finance/khata/",
            "/api/v1/finance/khata/villages/", f"/api/v1/finance/khata/{self.farmer.id}/", f"/api/v1/finance/khata/{self.farmer.id}/statement/",
            f"/api/v1/finance/khata/{self.farmer.id}/reminder/", "/api/v1/finance/payroll/periods/",
            f"/api/v1/finance/payroll/operators/{self.fleet['operator'].id}/earnings/", "/api/v1/finance/assets/",
            "/api/v1/finance/subsidy-claims/", "/api/v1/finance/obligations/", "/api/v1/finance/settings/",
        ]
        for url in gets:
            self.assertEqual(c.get(url).status_code, 403, url)
        for url in [f"/api/v1/invoices/{self.invoice.id}/payments/", f"/api/v1/invoices/{self.invoice.id}/credit-notes/",
                    f"/api/v1/finance/khata/{self.farmer.id}/payments/", "/api/v1/finance/payroll/periods/"]:
            self.assertEqual(c.post(url, {}, format="json").status_code, 403, url)


class ConcurrentPaymentTests(TransactionTestCase):
    def test_two_simultaneous_full_payments_only_one_wins(self):
        make_users()
        farmer, svc, _ = make_farmer(), make_services(), make_fleet()
        booking = completed_job(farmer, svc["seed"])
        invoice = Invoice.objects.get(booking=booking)
        results = []

        def worker():
            try:
                services.record_payment(Invoice.objects.get(pk=invoice.pk), amount=D("5400"), method="cash")
                results.append("ok")
            except BusinessError as exc:
                results.append(exc.code)
            finally:
                connection.close()

        threads = [threading.Thread(target=worker) for _ in range(3)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        self.assertEqual(sorted(results), ["ok", "overpayment", "overpayment"])
        invoice.refresh_from_db()
        self.assertEqual((invoice.amount_paid, invoice.status), (D("5400.00"), "paid"))


class WageTests(V2Base):
    def setUp(self):
        super().setUp()
        self.fleet["operator"].wage_rate = D("100")
        self.fleet["operator"].save()
        today = timezone.localdate()
        self.period = PayPeriod.objects.create(start=today - timedelta(days=7), end=today)

    def test_period_summary_endpoint_returns_per_operator_totals(self):
        payroll.generate_wages(self.period)
        r = self.client.get(f"/api/v1/finance/payroll/periods/{self.period.id}/summary/")
        self.assertEqual(r.status_code, 200, r.content[:300])
        data = r.json()
        self.assertEqual(len(data["summary"]["operators"]), 1)
        self.assertEqual(data["summary"]["operators"][0]["unpaid"], data["summary"]["operators"][0]["amount"])

    def test_overtime_math_is_decimal_exact(self):
        self.assertEqual(payroll.split_overtime(D("0"), D("10"), D("8")), (D("8.00"), D("2.00")))
        self.assertEqual(payroll.split_overtime(D("6"), D("4"), D("8")), (D("2.00"), D("2.00")))
        self.assertEqual(payroll.split_overtime(D("9"), D("1.5"), D("8")), (D("0.00"), D("1.50")))
        self.assertEqual(payroll.wage_amount(D("100"), D("8"), D("2"), D("1.5")), D("1100.00"))

    def test_generate_is_idempotent_and_never_double_pays(self):
        first = payroll.generate_wages(self.period)
        self.assertEqual(len(first["created"]), 1)
        entry = first["created"][0]
        self.assertEqual((entry.approved_hours, entry.amount, entry.source), (D("4.00"), D("400.00"), "booking_times"))
        again = payroll.generate_wages(self.period)
        self.assertEqual((len(again["created"]), again["existing"]), (0, 1))
        with self.assertRaises(IntegrityError), transaction.atomic():
            WageEntry.objects.create(period=self.period, operator=entry.operator, booking=entry.booking, work_date=entry.work_date,
                                     approved_hours=D("1"), regular_hours=D("1"), rate=D("100"), amount=D("100"))
        # a different period cannot re-pay the same work either
        other = PayPeriod.objects.create(start=self.period.start - timedelta(days=30), end=self.period.start - timedelta(days=8))
        self.assertEqual(len(payroll.generate_wages(other)["created"]), 0)
        payroll.approve_period(self.period)
        self.assertEqual(payroll.pay_period(self.period, method="cash"), 1)
        with self.assertRaises(BusinessError):
            payroll.pay_period(self.period, method="cash")
        self.period.refresh_from_db()
        self.assertEqual(self.period.status, "paid")
        with self.assertRaises(BusinessError):
            payroll.generate_wages(self.period)

    def test_operator_without_rate_is_skipped_with_reason(self):
        Operator = type(self.fleet["operator"])
        Operator.objects.filter(pk=self.fleet["operator"].pk).update(wage_rate=None)
        result = payroll.generate_wages(self.period)
        self.assertEqual(len(result["created"]), 0)
        self.assertIn("wage rate", result["skipped"][0]["reason"])

    def test_api_flow_manager_only(self):
        r = self.client.post("/api/v1/finance/payroll/periods/", {"start": str(self.period.start - timedelta(days=60)), "end": str(self.period.start - timedelta(days=50))}, format="json")
        self.assertEqual(r.status_code, 201)
        pid = self.period.id
        self.assertEqual(self.client.post(f"/api/v1/finance/payroll/periods/{pid}/generate/").json()["created"], 1)
        self.assertEqual(self.client.post(f"/api/v1/finance/payroll/periods/{pid}/approve/").status_code, 200)
        self.assertEqual(self.client.post(f"/api/v1/finance/payroll/periods/{pid}/pay/", {"method": "upi", "reference": "UTR55"}, format="json").status_code, 200)
        earn = self.client.get(f"/api/v1/finance/payroll/operators/{self.fleet['operator'].id}/earnings/").json()
        self.assertEqual((earn["totals"]["earned"], earn["totals"]["paid"]), (400.0, 400.0))


class AssetTests(TestCase):
    def test_emi_schedule_generation_and_overdue(self):
        asset = EquipmentAsset.objects.create(name="Tractor", purchase_cost=D("900000"), financed_amount=D("700000"), emi_amount=D("20000"),
                                              first_due_date=date(2027, 1, 31), tenure_months=4, lender="Example Bank")
        rows = assets.generate_emi_schedule(asset)
        self.assertEqual([r.due_date for r in rows], [date(2027, 1, 31), date(2027, 2, 28), date(2027, 3, 31), date(2027, 4, 30)])
        self.assertEqual(len(assets.generate_emi_schedule(asset)), 4)  # idempotent
        assets.sync_overdue(date(2027, 3, 1))
        self.assertEqual(EmiPayment.objects.filter(status="overdue").count(), 2)
        data = assets.obligations(30, today=date(2027, 3, 1))
        self.assertEqual((len(data["overdue"]), len(data["upcoming"]), data["overdue_total"]), (2, 1, D("40000")))
        assets.mark_emi_paid(rows[0])
        with self.assertRaises(BusinessError):
            assets.mark_emi_paid(rows[0])

    def test_subsidy_math_documents_and_workflow(self):
        asset = EquipmentAsset.objects.create(name="Harvester", purchase_cost=D("2500000"))
        claim = assets.create_subsidy_claim(asset, scheme_name="Example scheme")
        self.assertEqual((claim.subsidy_percent, claim.expected_amount), (D("40"), D("1000000.00")))
        self.assertEqual(claim.documents[0]["received"], False)
        assets.set_document(claim, name="Application form", received=True)
        claim.refresh_from_db()
        self.assertTrue(claim.documents[0]["received"])
        with self.assertRaises(BusinessError):
            assets.advance_subsidy(claim, "approved")  # cannot skip stages
        with self.assertRaises(BusinessError):
            assets.advance_subsidy(claim, "applied")  # needs an application number
        assets.advance_subsidy(claim, "applied", application_reference="ACK-1")
        for s in ("under_review", "approved"):
            assets.advance_subsidy(claim, s)
        with self.assertRaises(BusinessError):
            assets.advance_subsidy(claim, "received")  # amount required
        claim = assets.advance_subsidy(claim, "received", actual_received=D("950000"))
        self.assertEqual((claim.status, claim.history.count()), ("received", 5))
