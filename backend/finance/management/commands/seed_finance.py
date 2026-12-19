"""Synthetic demo data for the finance module (all names, amounts and loans are invented). Safe to run twice."""
from datetime import date, timedelta
from decimal import Decimal as D

from django.core.management.base import BaseCommand
from django.db.models import Max, Min
from django.utils import timezone

from accounts.models import User
from bookings.models import Booking
from equipment.models import Equipment
from finance import assets, khata, payroll, services
from finance.models import CreditNote, EquipmentAsset, Invoice, PayPeriod, ReminderLog, SubsidyClaim


class Command(BaseCommand):
    help = "Seed invoice due dates, deferred-until-harvest farmers, a credit note, reminder logs, a wage period and 2 equipment assets."

    def handle(self, *args, **options):
        manager = User.objects.filter(role="manager").order_by("id").first()
        self.seed_invoice_terms(manager)
        self.seed_wages()
        self.seed_assets(manager)
        self.stdout.write(self.style.SUCCESS("Finance demo data ready (synthetic)."))

    def seed_invoice_terms(self, manager):
        today = timezone.localdate()
        open_invoices = list(Invoice.objects.filter(status__in=["unpaid", "partial"]).order_by("id"))
        deferred_farmers = []
        for inv in open_invoices:
            created = timezone.localtime(inv.created_at).date()
            if inv.farmer_id in deferred_farmers or (len(deferred_farmers) < 2 and inv.farmer_id not in deferred_farmers and inv.id % 2 == 0):
                if inv.farmer_id not in deferred_farmers:
                    deferred_farmers.append(inv.farmer_id)
                services.set_payment_terms(inv, deferred_until_harvest=True, expected_payment_date=date(today.year + 1, 3, 31))
            elif inv.id % 3 == 0:
                services.set_payment_terms(inv, due_date=created + timedelta(days=7))  # overdue
            else:
                services.set_payment_terms(inv, due_date=created + timedelta(days=30))
        if not CreditNote.objects.exists():
            target = next((i for i in Invoice.objects.filter(status__in=["partial", "unpaid"]).order_by("id") if i.outstanding > 300), None)
            if target:
                services.add_credit_note(target, amount=D("250"), reason="Rain stopped work early - goodwill adjustment (demo)", user=manager)
        if not ReminderLog.objects.exists():
            for inv in Invoice.objects.filter(status__in=["partial", "unpaid"], due_date__lt=today).select_related("farmer")[:2]:
                drafts = khata.reminder_drafts(inv.farmer)
                khata.log_reminder_sent(inv.farmer, language="hi", text=drafts["hindi"]["text"], user=manager)

    def seed_wages(self):
        window = Booking.objects.filter(status="completed").aggregate(lo=Min("actual_start"), hi=Max("actual_end"))
        if not window["lo"]:
            return
        start, end = timezone.localtime(window["lo"]).date(), timezone.localtime(window["hi"]).date()
        period, _ = PayPeriod.objects.get_or_create(start=start, end=end)
        if period.status == PayPeriod.Status.OPEN:
            payroll.generate_wages(period)

    def seed_assets(self, manager):
        today = timezone.localdate()
        tractor_eq = Equipment.objects.filter(code="TR-01").first()
        harvester_eq = Equipment.objects.filter(code="HC-02").first()
        tractor, created = EquipmentAsset.objects.get_or_create(
            name="Tractor loan - Mahindra 575 DI", defaults=dict(
                equipment=tractor_eq, purchase_cost=D("720000"), purchase_date=today.replace(year=today.year - 1, day=5),
                financed_amount=D("540000"), lender="Example Bank (demo)", emi_amount=D("14500"),
                first_due_date=date(today.year - 1, today.month, 5), tenure_months=48, notes="Synthetic demo loan"))
        if created:
            rows = assets.generate_emi_schedule(tractor)
            for emi in rows:
                if emi.due_date < today - timedelta(days=20):  # all but the most recent are settled
                    assets.mark_emi_paid(emi, reference=f"DEMO-{emi.sequence:02d}")
        harvester, created = EquipmentAsset.objects.get_or_create(
            name="New combine harvester", defaults=dict(
                equipment=harvester_eq, purchase_cost=D("2800000"), purchase_date=today - timedelta(days=45),
                financed_amount=D("1500000"), lender="Example Bank (demo)", emi_amount=D("38000"),
                first_due_date=today + timedelta(days=12), tenure_months=60, notes="Synthetic demo asset"))
        if created:
            assets.generate_emi_schedule(harvester)
        if not SubsidyClaim.objects.filter(asset=harvester).exists():
            claim = assets.create_subsidy_claim(harvester, scheme_name="Example farm-machinery subsidy (40% - verify eligibility)",
                                                subsidy_percent=D("40"), user=manager)
            for doc in claim.documents[: len(claim.documents) // 2]:
                assets.set_document(claim, name=doc["name"], received=True)
            assets.advance_subsidy(claim, "applied", application_reference="DEMO-ACK-2026-0412", note="Submitted at district office (demo)", user=manager)
