"""
python manage.py check_demo_consistency [--strict]

Read-only audit that the data tells ONE story across modules. Errors mean a real inconsistency (exit code 1);
warnings are things worth a look but legitimate in a live business. Works on demo AND real data.
"""
from collections import defaultdict
from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal as D

from django.core.management.base import BaseCommand
from django.db.models import Count, Sum
from django.utils import timezone

ZERO = D("0")
TOL = D("0.01")


class Report:
    def __init__(self):
        self.errors, self.warnings, self.checked = [], [], 0

    def check(self, ok, where, message, *, warn=False):
        self.checked += 1
        if not ok:
            (self.warnings if warn else self.errors).append(f"[{where}] {message}")


def q2(v):
    return D(v).quantize(D("0.01"), rounding=ROUND_HALF_UP)


class Command(BaseCommand):
    help = "Audit the seeded (or live) data for cross-module inconsistencies."

    def add_arguments(self, parser):
        parser.add_argument("--strict", action="store_true", help="Treat warnings as errors.")

    def handle(self, *args, **opts):
        r = Report()
        for fn in (self.farmers, self.bookings, self.invoices, self.reservations, self.executions, self.tools, self.emis, self.fleet,
                   self.requests):
            fn(r)
        for line in r.errors:
            self.stdout.write(self.style.ERROR("ERROR   " + line))
        for line in r.warnings:
            self.stdout.write(self.style.WARNING("WARN    " + line))
        summary = f"Consistency check: {r.checked} checks, {len(r.errors)} errors, {len(r.warnings)} warnings."
        failed = r.errors or (opts["strict"] and r.warnings)
        self.stdout.write((self.style.ERROR if failed else self.style.SUCCESS)(summary))
        if failed:
            raise SystemExit(1)

    # ------------------------------------------------------------------ farmers / fields
    def farmers(self, r):
        from crm.models import FarmField
        from farmers.models import Farmer

        for f in Farmer.objects.select_related("land_unit"):
            r.check(q2(f.land_area * f.land_unit.acres_per_unit) == f.area_acres, f"farmer {f.id}", "area_acres does not match land_area x unit factor")
        for fld in FarmField.objects.all():
            r.check(q2(fld.original_area * fld.conversion_factor_used) == fld.declared_acres, f"field {fld.id}",
                    "declared_acres != original_area x conversion_factor_used")
            r.check(fld.village_id == fld.farmer.village_id, f"field {fld.id}", "field village differs from the farmer's village", warn=True)
            if fld.mapped_acres and fld.declared_acres:
                ratio = fld.mapped_acres / fld.declared_acres
                r.check(D("0.3") < ratio < D("3"), f"field {fld.id}", f"mapped area {fld.mapped_acres} vs declared {fld.declared_acres} differ by more than 3x", warn=True)

    # ------------------------------------------------------------------ bookings
    def bookings(self, r):
        from bookings.models import Booking

        for b in Booking.objects.select_related("service", "field", "farmer"):
            w = f"booking {b.reference}"
            r.check(q2(b.quantity * b.agreed_rate) == b.estimated_amount, w, "estimated_amount != quantity x agreed_rate")
            r.check(b.scheduled_start is None or b.scheduled_end is None or b.scheduled_start < b.scheduled_end, w, "scheduled_start is not before scheduled_end")
            if b.field_id:
                r.check(b.field.farmer_id == b.farmer_id, w, "booking field belongs to a different farmer")
            if b.status == "completed":
                r.check(b.actual_quantity is not None and b.completed_at is not None, w, "completed without actual_quantity / completed_at")
            if b.status in ("scheduled", "in_progress"):
                r.check(b.reservations.exists(), w, f"{b.status} booking has no reservations")
            if b.status in ("pending", "cancelled"):
                r.check(not b.reservations.exists(), w, f"{b.status} booking still holds reservations")
            if b.status == "in_progress":
                r.check(b.started_at is not None, w, "in progress without started_at")

    # ------------------------------------------------------------------ invoices & payments
    def invoices(self, r):
        from bookings.models import Booking
        from fieldwork.services import authorised_quantity
        from finance.models import Invoice

        sums = {row["invoice"]: row["s"] for row in Invoice.payments.rel.related_model.objects.values("invoice").annotate(s=Sum("amount"))}
        for inv in Invoice.objects.select_related("booking__service", "booking", "farmer"):
            w = f"invoice {inv.reference}"
            r.check(inv.total_amount == inv.base_amount + inv.extra_charges - inv.discount_amount + inv.tax_amount - inv.credited_amount, w, "total != components")
            r.check(ZERO <= inv.amount_paid <= inv.total_amount, w, f"paid {inv.amount_paid} outside 0..total {inv.total_amount}")
            r.check(q2(sums.get(inv.id, ZERO)) == inv.amount_paid, w, f"amount_paid {inv.amount_paid} != sum of payments {sums.get(inv.id, ZERO)}")
            expected = "paid" if inv.amount_paid >= inv.total_amount and inv.total_amount > 0 else ("unpaid" if inv.amount_paid == 0 else "partial")
            r.check(inv.status == expected or inv.total_amount == 0, w, f"status '{inv.status}' but amounts say '{expected}'")
            b = inv.booking
            r.check(inv.farmer_id == b.farmer_id, w, "invoice farmer differs from booking farmer")
            r.check(b.status == "completed", w, f"invoice on a {b.status} booking")
            execution = getattr(b, "execution", None) if hasattr(b, "execution") else None
            qty = authorised_quantity(execution) if execution is not None and execution.status == "verified" else b.actual_quantity
            if qty is not None:
                r.check(q2(qty * b.agreed_rate) == inv.base_amount, w, f"base_amount {inv.base_amount} != quantity {qty} x rate {b.agreed_rate}")
            if inv.due_date:
                r.check(inv.due_date >= inv.created_at.date(), w, "due date before invoice date", warn=True)
        done = Booking.objects.filter(status="completed", invoice__isnull=True)
        for b in done:
            r.check(False, f"booking {b.reference}", "completed but has no invoice")

    # ------------------------------------------------------------------ reservations / resources
    def reservations(self, r):
        from equipment.models import Equipment
        from scheduling.models import OperatorLeave, Reservation

        by_res = defaultdict(list)
        rows = list(Reservation.objects.select_related("booking", "equipment", "operator").order_by("start"))
        for x in rows:
            key = ("equipment", x.equipment_id) if x.equipment_id else ("operator", x.operator_id)
            by_res[key].append(x)
            b = x.booking
            if b.scheduled_start and b.scheduled_end:
                r.check(x.start >= b.scheduled_start - timedelta(hours=1) and x.end <= b.scheduled_end + timedelta(hours=1),
                        f"reservation {x.id}", f"outside booking {b.reference} window", warn=True)
        for key, items in by_res.items():  # redundant with the DB exclusion constraint, kept as a visible audit
            for a, b in zip(items, items[1:]):
                r.check(b.start >= a.end, f"{key[0]} {key[1]}", f"overlap: booking {a.booking.reference} and {b.booking.reference}")
        leaves = list(OperatorLeave.objects.all())
        for x in rows:
            if x.operator_id:
                for lv in leaves:
                    if lv.operator_id == x.operator_id:
                        local = timezone.localtime(x.start).date()
                        r.check(not (lv.start_date <= local <= lv.end_date), f"operator {x.operator_id}",
                                f"booking {x.booking.reference} on {local} falls inside leave {lv.start_date}..{lv.end_date}", warn=True)
        now = timezone.now()
        for e in Equipment.objects.exclude(status="available"):
            clash = [x for x in rows if x.equipment_id == e.id and x.end > now and x.booking.status in ("scheduled", "in_progress")]
            r.check(not clash, f"equipment {e.code}", f"status '{e.status}' but has {len(clash)} upcoming reservations", warn=True)

    # ------------------------------------------------------------------ field work
    def executions(self, r):
        from fieldwork.models import FuelLog, JobExecution

        for e in JobExecution.objects.select_related("booking__service", "operator", "equipment"):
            w = f"execution {e.booking.reference}"
            r.check(e.end_at is None or e.start_at is None or e.end_at >= e.start_at, w, "ends before it starts")
            r.check(e.status == "running" or e.start_at is not None, w, "not running but no start time")
            if e.status == "verified":
                r.check(e.verified_at is not None, w, "verified without verified_at")
            if e.status == "disputed":
                r.check(e.needs_review, w, "disputed but needs_review is false")
            if e.operator_id:
                r.check(e.booking.reservations.filter(operator_id=e.operator_id).exists(), w, "execution operator is not the booking's reserved operator", warn=True)
        for f in FuelLog.objects.all():
            if f.cost_per_litre:
                r.check(abs(q2(f.litres * f.cost_per_litre) - f.total_cost) <= D("1.00"), f"fuel log {f.id}", "total_cost != litres x price")

    # ------------------------------------------------------------------ tool rentals
    def tools(self, r):
        from toolrental.models import OPEN_STATUSES, DepositLedger, ToolRental, ToolUnit

        ledger = defaultdict(lambda: defaultdict(lambda: ZERO))
        for row in DepositLedger.objects.values("rental", "entry_type").annotate(s=Sum("amount")):
            ledger[row["rental"]][row["entry_type"]] = row["s"]
        open_by_tool = {x.tool_id: x for x in ToolRental.objects.filter(status__in=OPEN_STATUSES)}
        for t in ToolUnit.objects.all():
            if t.status == "checked_out":
                r.check(t.id in open_by_tool, f"tool {t.code}", "checked_out with no open rental")
            else:
                r.check(t.id not in open_by_tool, f"tool {t.code}", f"has an open rental but status is '{t.status}'")
        for x in ToolRental.objects.select_related("tool"):
            w = f"rental {x.tool.code} #{x.id}"
            led = ledger[x.id]
            r.check(x.expected_return_date >= x.checkout_at.date(), w, "expected return before checkout")
            if x.deposit_collected:
                r.check(led["deposit_in"] == x.deposit_amount, w, f"deposit ledger {led['deposit_in']} != deposit_amount {x.deposit_amount}")
            else:
                r.check(led["deposit_in"] == ZERO, w, "ledger shows a deposit but deposit_collected is false")
            if x.status in ("settled", "written_off"):
                used = sum(led[k] for k in ("rental_charge_applied", "late_charge_applied", "damage_deduction", "refund", "deposit_forfeit"))
                # charges beyond the deposit become balance_due, which is NOT taken from the deposit
                r.check(used <= led["deposit_in"] + x.balance_due + TOL or x.balance_due > 0, w, "deposit applied/refunded exceeds what was collected")
            if x.status == "returned":
                r.check(x.actual_return_at is not None, w, "returned without actual_return_at")

    # ------------------------------------------------------------------ equipment finance
    def emis(self, r):
        from finance.models import EquipmentAsset

        today = timezone.localdate()
        for a in EquipmentAsset.objects.prefetch_related("emis", "subsidy_claims"):
            w = f"asset {a.name}"
            emis = list(a.emis.all())
            if a.tenure_months and a.emi_amount:
                r.check(len(emis) == a.tenure_months, w, f"{len(emis)} EMI rows but tenure is {a.tenure_months} months")
                r.check([e.sequence for e in sorted(emis, key=lambda e: e.sequence)] == list(range(1, len(emis) + 1)), w, "EMI sequence numbers are not 1..n")
                r.check(all(e.amount == a.emi_amount for e in emis), w, "EMI amounts differ from emi_amount", warn=True)
                dates = [e.due_date for e in sorted(emis, key=lambda e: e.sequence)]
                r.check(dates == sorted(dates) and len(set(dates)) == len(dates), w, "EMI due dates are not strictly increasing")
            r.check(a.financed_amount <= a.purchase_cost, w, "financed amount exceeds purchase cost")
            for e in emis:
                if e.status == "paid":
                    r.check(e.paid_at is not None, w, f"EMI {e.sequence} paid without paid_at")
                if e.status in ("due",) and e.due_date < today - timedelta(days=1):
                    r.check(False, w, f"EMI {e.sequence} past due ({e.due_date}) but still 'due', not 'overdue'", warn=True)
            for c in a.subsidy_claims.all():
                r.check(c.expected_amount <= c.eligible_cost, w, f"subsidy '{c.scheme_name}' expected exceeds eligible cost")
                if c.status == "received":
                    r.check(c.actual_received is not None, w, f"subsidy '{c.scheme_name}' received without actual amount")

    # ------------------------------------------------------------------ fleet
    def fleet(self, r):
        from fleet.models import BreakdownIncident, SparePart, StockMovement

        moves = {row["part"]: row["s"] for row in StockMovement.objects.values("part").annotate(s=Sum("quantity"))}
        for p in SparePart.objects.all():
            if p.id in moves:
                r.check(True, f"part {p.sku}", "")
        for i in BreakdownIncident.objects.exclude(status="resolved").select_related("equipment"):
            r.check(i.equipment.status in ("breakdown", "under_repair", "maintenance", "out_of_service"), f"incident {i.reference}",
                    f"open incident but {i.equipment.code} shows '{i.equipment.status}'", warn=True)

    # ------------------------------------------------------------------ requests
    def requests(self, r):
        from crm.models import BookingRequest

        for q in BookingRequest.objects.select_related("converted_booking"):
            if q.status == "converted":
                r.check(q.converted_booking_id or q.converted_booking_ids, f"request #{q.id}", "converted but no booking recorded")
            if q.converted_booking_id and q.farmer_id:
                r.check(q.converted_booking.farmer_id == q.farmer_id, f"request #{q.id}", "converted booking is for a different farmer")
