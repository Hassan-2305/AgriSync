"""
python manage.py seed_scale [--villages 40 --farmers 1200 --bookings-per-100-farmers 12]

OPTIONAL bulk mode (the problem statement talks about ~40 villages / ~1,200 farmers; the default demo has 10 / 120 so
start-up stays fast). Run AFTER seed_demo. Deterministic and idempotent: villages are keyed by name, farmers by phone
(prefix 96...), one saved field per farmer, and a modest history of completed jobs (marked "[scale-N]") with invoices and
a mix of payment states. Re-running adds nothing. Names are SYNTHETIC combinations, phone numbers are invented.
"""
import random
from datetime import datetime, time, timedelta
from decimal import Decimal as D

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from bookings import services as booking_services
from bookings.models import Booking, Service
from crm.models import FarmField
from crm.services import snapshot_field_area
from equipment.models import Equipment, Operator
from farmers.models import Farmer, LandUnit, Village
from finance.services import record_payment
from scheduling import scheduler
from scheduling.models import Reservation

MARK = "[scale-"
PREFIX = ["Ram", "Shiv", "Krishna", "Lakshmi", "Nand", "Gokul", "Hari", "Surya", "Chandra", "Ganga", "Bhim", "Anand", "Mohan", "Vijay", "Kishan"]
SUFFIX = ["pur", "gaon", "khedi", "wadi", "nagar", "pura", "kheda", "ganj"]
FIRST = ["Aarav", "Deepak", "Girish", "Harish", "Jitendra", "Kanhaiya", "Lokesh", "Mukesh", "Naresh", "Omkar", "Pankaj", "Raju",
         "Sanjay", "Tarun", "Umesh", "Vikram", "Yogesh", "Arjun", "Bablu", "Chetan", "Dilip", "Ishwar", "Jayant", "Kamlesh"]
LAST = ["Patel", "Patidar", "Chouhan", "Solanki", "Malviya", "Verma", "Rathore", "Yadav", "Dangi", "Mandloi", "Jat", "Gurjar",
        "Sharma", "Tomar", "Parmar", "Bhilala", "Nagar", "Joshi", "Pandya", "Baghel"]
CROPS = ["soybean", "wheat", "gram", "maize", "cotton"]
DEPOT = (D("22.7196"), D("75.8577"))


class Command(BaseCommand):
    help = "Optional bulk demo data: more villages/farmers/fields plus a modest booking history (deterministic, idempotent)."

    def add_arguments(self, parser):
        parser.add_argument("--villages", type=int, default=40)
        parser.add_argument("--farmers", type=int, default=1200)
        parser.add_argument("--bookings-per-100-farmers", type=int, default=12, dest="per100")

    @transaction.atomic
    def handle(self, *args, **o):
        if not Service.objects.exists() or not LandUnit.objects.filter(code="acre").exists():
            raise CommandError("Run seed_demo first (services, land units and fleet are needed).")
        if not (1 <= o["villages"] <= 400 and 1 <= o["farmers"] <= 20000):
            raise CommandError("villages must be 1..400 and farmers 1..20000.")
        self.rng = random.Random(4040)
        self.today = timezone.localdate()
        before = (Village.objects.count(), Farmer.objects.count(), FarmField.objects.count(), Booking.objects.count())
        villages = self.villages(o["villages"])
        farmers = self.farmers(o["farmers"], villages)
        self.fields(farmers)
        self.bookings(farmers, max(0, o["farmers"] * o["per100"] // 100))
        after = (Village.objects.count(), Farmer.objects.count(), FarmField.objects.count(), Booking.objects.count())
        names = ("villages", "farmers", "fields", "bookings")
        self.stdout.write(self.style.SUCCESS("seed_scale done (synthetic): " + ", ".join(
            f"{n} {a} (+{a - b})" for n, b, a in zip(names, before, after))))

    # ------------------------------------------------------------------
    def villages(self, n):
        out = []
        for i in range(n):
            name = f"{PREFIX[i % len(PREFIX)]}{SUFFIX[(i // len(PREFIX)) % len(SUFFIX)]}"
            if i >= len(PREFIX) * len(SUFFIX):
                name += f" {i}"
            km = D(5 + (i * 7) % 52)
            ang = (i * 137.5) % 360  # golden-angle scatter around the depot: deterministic, no clustering
            import math

            dlat = D(str(round(math.sin(math.radians(ang)) * float(km) / 111, 6)))
            dlon = D(str(round(math.cos(math.radians(ang)) * float(km) / 102, 6)))
            v, _ = Village.objects.get_or_create(name=name, defaults=dict(
                distance_km=km, latitude=DEPOT[0] + dlat, longitude=DEPOT[1] + dlon))
            out.append(v)
        return out

    def farmers(self, n, villages):
        units = {u.code: u for u in LandUnit.objects.all()}
        existing = {f.phone for f in Farmer.objects.filter(phone__startswith="96")}
        out = []
        for i in range(n):
            phone = f"96{(30000000 + i * 7727) % 100000000:08d}"
            name = f"{FIRST[i % len(FIRST)]} {self.rng.choice(LAST)}"
            unit = units["bigha"] if self.rng.random() < 0.4 and "bigha" in units else units["acre"]
            area = D(self.rng.randint(2, 20)) if unit.code == "bigha" else D(self.rng.randint(2, 15))
            village = villages[i % len(villages)]
            if phone in existing:
                out.append(Farmer.objects.get(phone=phone))
                continue
            out.append(Farmer.objects.create(name=name, phone=phone, village=village, land_area=area, land_unit=unit,
                                             address=f"Village {village.name}, Indore district"))
        return out

    def fields(self, farmers):
        have = set(FarmField.objects.filter(farmer__in=farmers).values_list("farmer_id", flat=True))
        for f in farmers:
            crop = self.rng.choice(CROPS)  # always drawn, so a re-run consumes the same random stream
            jitter = (self.rng.randint(-60, 60), self.rng.randint(-60, 60))
            if f.pk in have or f.land_area <= 0:
                continue
            factor, acres = snapshot_field_area(area=f.land_area, unit=f.land_unit, village=f.village)
            v = f.village
            FarmField.objects.create(
                farmer=f, name="Main field", village=v, crop=crop, original_area=f.land_area, original_unit=f.land_unit,
                conversion_factor_used=factor, declared_acres=acres,
                latitude=v.latitude + D(jitter[0]) / D(10000) if v.latitude is not None else None,
                longitude=v.longitude + D(jitter[1]) / D(10000) if v.longitude is not None else None)

    # ------------------------------------------------------------------ jobs
    def bookings(self, farmers, count):
        svc = {s.code: s for s in Service.objects.all()}
        codes = [c for c in ("tractor-rotavator", "seed-drilling", "combine-harvesting", "straw-reaping") if c in svc]
        machines = {c: list(Equipment.objects.filter(category=c, status="available").prefetch_related("compatible_tractors").order_by("code"))
                    for c in ("tractor", "rotavator", "seed_drill", "combine_harvester", "straw_reaper", "small_tool")}
        operators = list(Operator.objects.filter(is_active=True))
        busy = {}
        for r in Reservation.objects.all():
            busy.setdefault(("equipment", r.equipment_id) if r.equipment_id else ("operator", r.operator_id), []).append((r.start, r.end))
        done_marks = set(Booking.objects.filter(notes__startswith=MARK).values_list("notes", flat=True))
        for n in range(1, count + 1):
            service = svc[codes[self.rng.randrange(len(codes))]]
            day = self.today - timedelta(days=self.rng.randint(8, 70))
            hour = self.rng.choice([6, 8, 10, 12, 14])
            qty = {"hour": self.rng.randint(2, 6), "acre": self.rng.randint(3, 12), "day": 1}[service.billing_unit]
            factor = self.rng.choice([0.9, 1.0, 1.0, 1.1])
            pay = self.rng.choice(["cash", "upi", "partial", "none", "cash"])
            farmer = farmers[self.rng.randrange(len(farmers))]
            note = f"{MARK}{n:04d}] synthetic bulk job"
            if note in done_marks:
                continue
            booking = booking_services.create_booking(farmer=farmer, service=service, requested_date=day, quantity=D(qty),
                                                      notes=note, allow_past=True)
            Booking.objects.filter(pk=booking.pk).update(created_at=timezone.make_aware(datetime.combine(day - timedelta(days=2), time(10))))
            start = timezone.make_aware(datetime.combine(day, time(hour)))
            duration = timedelta(hours=float(booking.estimated_duration_hours))
            plan = scheduler.plan_for_slot(booking.service, start, start + duration, busy, machines, operators)
            if not plan:  # no free crew that day: leave nothing half-made
                booking_services.cancel_booking(booking)
                continue
            scheduler._save_plan(booking, plan)
            for m in plan.equipment:
                busy.setdefault(("equipment", m.id), []).append((plan.start, plan.end))
            if plan.operator:
                busy.setdefault(("operator", plan.operator.id), []).append((plan.start, plan.end))
            booking_services.start_booking(booking, meter_start=None)
            actual = D(qty) if service.billing_unit == "day" else max(D("0.5"), (D(qty) * D(str(factor))).quantize(D("0.5")))
            end = plan.start + duration
            booking_services.complete_booking(booking, actual_quantity=actual, actual_start=plan.start, actual_end=end,
                                              completion_notes="Synthetic bulk job.")
            Booking.objects.filter(pk=booking.pk).update(started_at=plan.start, completed_at=end)
            invoice = booking.invoice
            type(invoice).objects.filter(pk=invoice.pk).update(created_at=end)
            if pay in ("cash", "upi"):
                record_payment(invoice, amount=invoice.total_amount, method=pay, paid_at=end + timedelta(days=1),
                               reference="" if pay == "cash" else f"UPI{self.rng.randint(10**9, 10**10 - 1)}")
            elif pay == "partial":
                record_payment(invoice, amount=(invoice.total_amount * D("0.4")).quantize(D("1")), method="cash", paid_at=end + timedelta(days=1))
