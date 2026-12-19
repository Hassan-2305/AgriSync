"""
python manage.py seed_demo

Populates PostgreSQL with a realistic, DETERMINISTIC demo for "Dharti Agri Rentals" (random seed fixed, natural keys
used with get_or_create). Re-running never deletes or duplicates anything; demo bookings are only created once.

What comes from the problem statement vs. what is invented for the demo:
  FROM THE PDF : 8 tractors, 5 seed drills, 2 combine harvesters, 2 straw reapers, 10 operators, the four service rates.
  INVENTED     : 10 villages / 120 farmers (the PDF says ~40 villages / 1,200 farmers), 6 rotavators, 7 small tools,
                 straw-reaping rate (not in the PDF), bigha = 0.25 acre (configurable in admin), work-rates (acres/hour),
                 all names, phone numbers, engine hours and booking history.
"""
import random
from datetime import datetime, time, timedelta
from decimal import Decimal

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from accounts.models import User
from bookings import services as booking_services
from bookings.models import Booking, Service
from equipment.models import Equipment, Operator
from farmers.models import Farmer, LandUnit, Village
from finance.models import Invoice
from finance.services import record_payment
from scheduling import scheduler
from scheduling.models import Reservation

D = Decimal
MARK = "[demo-"

VILLAGES = [("Sanwer", 28), ("Depalpur", 38), ("Mhow", 22), ("Betma", 31), ("Gautampura", 35),
            ("Kanadiya", 12), ("Hatod", 25), ("Banganga", 9), ("Rau", 15), ("Simrol", 24)]
FIRST = ["Ramesh", "Suresh", "Mahesh", "Dinesh", "Kailash", "Mohan", "Rajendra", "Bhagwan", "Prakash", "Vijay", "Anil",
         "Sunil", "Ashok", "Hemant", "Gopal", "Narayan", "Shivnarayan", "Ratan", "Lakhan", "Devilal", "Bhura", "Kamal",
         "Jagdish", "Santosh", "Manoj", "Pappu", "Mangilal", "Radheshyam", "Hari", "Omprakash"]
LAST = ["Patel", "Patidar", "Chouhan", "Solanki", "Malviya", "Verma", "Rathore", "Yadav", "Dangi", "Mandloi", "Jat",
        "Gurjar", "Sharma", "Tomar", "Parmar", "Bhilala", "Nagar", "Joshi"]

TRACTORS = ["Mahindra 575 DI", "Swaraj 744 FE", "John Deere 5050 D", "Sonalika DI 745", "New Holland 3630",
            "Massey Ferguson 241", "Kubota MU5501", "Eicher 480"]
# attachment -> tractor numbers it can be hitched to (explicit compatibility, deliberately NOT "all tractors")
ROTAVATOR_COMPAT = [(1, 2, 3), (2, 3, 5), (4, 5, 6), (6, 7, 8), (1, 7, 8), (3, 4, 6)]
SEED_DRILL_COMPAT = [(1, 2, 5), (2, 3, 6), (3, 4, 7), (5, 7, 8), (1, 6, 8)]
STRAW_REAPER_COMPAT = [(5, 6, 7, 8), (1, 2, 3, 4)]

OPERATORS = [  # name, skills, shift, wage
    ("Ramesh Patidar", ["tractor", "rotavator", "seed_drill"], ("06:00", "18:00"), 160),
    ("Suresh Chouhan", ["tractor", "rotavator"], ("06:00", "18:00"), 150),
    ("Mahesh Verma", ["tractor", "seed_drill", "straw_reaper"], ("06:00", "18:00"), 160),
    ("Dinesh Solanki", ["tractor", "rotavator", "seed_drill"], ("07:00", "17:00"), 155),
    ("Kailash Malviya", ["tractor", "rotavator", "seed_drill"], ("06:00", "18:00"), 150),
    ("Bhagwan Rathore", ["combine_harvester", "straw_reaper"], ("06:00", "18:00"), 220),
    ("Prakash Jat", ["combine_harvester"], ("06:00", "18:00"), 210),
    ("Vijay Mandloi", ["tractor", "straw_reaper", "rotavator"], ("06:00", "18:00"), 150),
    ("Anil Dangi", ["tractor", "seed_drill"], ("06:00", "18:00"), 145),
    ("Rakesh Yadav", ["tractor", "rotavator", "seed_drill"], ("07:00", "17:00"), 150),
]


class Command(BaseCommand):
    help = "Seed deterministic demo data (safe to re-run)."

    @transaction.atomic
    def handle(self, *args, **options):
        self.rng = random.Random(2026)
        self.today = timezone.localdate()
        self.now = timezone.now()
        self.seed_units_villages_services()
        self.seed_farmers()
        self.seed_fleet()
        self.seed_operators()
        if Booking.objects.filter(notes__startswith=MARK).exists():
            self.stdout.write("Demo bookings already exist - skipping booking history (nothing deleted).")
        else:
            self.seed_bookings()
        self.stdout.write(self.style.SUCCESS(
            f"Seed complete: {Farmer.objects.count()} farmers, {Equipment.objects.count()} machines, "
            f"{Operator.objects.count()} operators, {Booking.objects.count()} bookings."))

    # ------------------------------------------------------------------ reference data
    def seed_units_villages_services(self):
        for code, name, factor, note in [
            ("acre", "Acre", "1", ""),
            ("bigha", "Bigha (Indore demo value)", "0.25", "Local size varies by district - verify and edit for your locality."),
            ("hectare", "Hectare", "2.47105", ""),
        ]:
            LandUnit.objects.get_or_create(code=code, defaults=dict(name=name, acres_per_unit=D(factor), note=note))
        for name, km in VILLAGES:
            Village.objects.get_or_create(name=name, defaults={"distance_km": km})
        for code, name, desc, unit, price, cats, skill, rate in [
            ("tractor-rotavator", "Tractor + Rotavator", "Soil preparation with operator and diesel", "hour", 1000, ["tractor", "rotavator"], "tractor", None),
            ("seed-drilling", "Seed Drill", "Sows soybean or wheat in straight rows", "acre", 900, ["tractor", "seed_drill"], "seed_drill", "2.0"),
            ("combine-harvesting", "Combine Harvester", "Cuts, threshes and cleans in one pass", "acre", 2000, ["combine_harvester"], "combine_harvester", "1.5"),
            ("small-tools", "Small Tools", "Battery sprayers and water pumps (per day)", "day", 300, ["small_tool"], "", None),
            ("straw-reaping", "Straw Reaper", "Stubble management after harvest (DEMO RATE - not in the problem statement)", "acre", 700, ["tractor", "straw_reaper"], "straw_reaper", "2.5"),
        ]:
            Service.objects.get_or_create(code=code, defaults=dict(
                name=name, description=desc, billing_unit=unit, unit_price=D(price), required_categories=cats,
                operator_skill=skill, acres_per_hour=D(rate) if rate else None))

    def seed_farmers(self):
        villages, units = list(Village.objects.order_by("id")), {u.code: u for u in LandUnit.objects.all()}
        for i in range(120):
            phone = f"98{(10000000 + i * 7919) % 100000000:08d}"
            name = f"{FIRST[i % len(FIRST)]} {self.rng.choice(LAST)}"
            unit = units["bigha"] if self.rng.random() < 0.4 else units["acre"]
            area = D(self.rng.randint(2, 20)) if unit.code == "bigha" else D(self.rng.randint(2, 15))
            Farmer.objects.get_or_create(phone=phone, defaults=dict(
                name=name, village=villages[i % len(villages)], land_area=area, land_unit=unit,
                address=f"Village {villages[i % len(villages)].name}, Indore district"))

    def seed_fleet(self):
        def machine(code, name, category, hours=None, service_in=None, brand=""):
            e, created = Equipment.objects.get_or_create(code=code, defaults=dict(
                name=name, category=category, brand_model=brand,
                engine_hours=D(hours) if hours is not None else None,
                next_service_hours=D(hours + service_in) if hours is not None else None))
            return e

        def attach(attachment, tractor_numbers):
            if not attachment.compatible_tractors.exists():  # never overwrite edits made later in admin/UI
                attachment.compatible_tractors.set([tractors[t] for t in tractor_numbers])

        tractors = {}
        for n, model in enumerate(TRACTORS, 1):
            hours = 900 + self.rng.randint(0, 2400)
            tractors[n] = machine(f"TR-{n:02d}", f"Tractor {model}", "tractor", hours, [180, 90, 140, 60, 210, -10, 120, 75][n - 1], model)
        for n, compat in enumerate(ROTAVATOR_COMPAT, 1):
            attach(machine(f"RT-{n:02d}", f"Rotavator {n}", "rotavator"), compat)
        for n, compat in enumerate(SEED_DRILL_COMPAT, 1):
            attach(machine(f"SD-{n:02d}", f"Seed drill {n}", "seed_drill"), compat)
        for n, compat in enumerate(STRAW_REAPER_COMPAT, 1):
            attach(machine(f"SR-{n:02d}", f"Straw reaper {n}", "straw_reaper"), compat)
        machine("HC-01", "Combine harvester (Preet 987)", "combine_harvester", 1380, 15, "Preet 987")
        machine("HC-02", "Combine harvester (Kartar 4000)", "combine_harvester", 1440, -80, "Kartar 4000")
        for n in range(1, 8):
            machine(f"ST-{n:02d}", "Battery sprayer" if n <= 4 else "Water pump", "small_tool")

        # Demo scenario: machines under maintenance (set once; later edits by the user are respected).
        for code, note in [("TR-04", "Hydraulic lift repair"), ("HC-02", "Snapped belt - spare awaited; service was overdue by 80 h")]:
            Equipment.objects.filter(code=code, notes="").update(status="maintenance", notes=note)

    def seed_operators(self):
        linked = User.objects.filter(username="operator1").first()
        for n, (name, skills, (s, e), wage) in enumerate(OPERATORS):
            op, _ = Operator.objects.get_or_create(name=name, defaults=dict(
                phone=f"97{(20000000 + n * 104729) % 100000000:08d}", skills=skills, shift_start=s, shift_end=e,
                wage_rate=D(wage), user=linked if n == 0 else None))
        # "Two operators have gone home to sow their own fields" - one is inactive in the demo.
        Operator.objects.filter(name="Anil Dangi", notes="").update(is_active=False, notes="On leave - sowing own field")

    # ------------------------------------------------------------------ bookings
    def local(self, day, hour, minute=0):
        return timezone.make_aware(datetime.combine(day, time(hour, minute)))

    def new_booking(self, n, farmer, service, day, quantity, created_at, note="", **kw):
        booking = booking_services.create_booking(
            farmer=farmer, service=service, requested_date=day, quantity=D(quantity),
            notes=f"{MARK}{n:02d}] {note}".strip(), allow_past=True, **kw)
        Booking.objects.filter(pk=booking.pk).update(created_at=created_at)
        booking.refresh_from_db()
        return booking

    def place(self, booking, start, busy, machines, operators, status=None):
        """Reserve resources at a fixed start (seed-only: bypasses the 'not in the past' rule), no conflicts."""
        duration = timedelta(hours=float(booking.estimated_duration_hours))
        plan = scheduler.plan_for_slot(booking.service, start, start + duration, busy, machines, operators)
        if not plan:
            return None
        scheduler._save_plan(booking, plan)
        for m in plan.equipment:
            busy.setdefault(("equipment", m.id), []).append((plan.start, plan.end))
        if plan.operator:
            busy.setdefault(("operator", plan.operator.id), []).append((plan.start, plan.end))
        return plan

    def seed_bookings(self):
        rng, today = self.rng, self.today
        farmers = list(Farmer.objects.filter(is_active=True).order_by("id")[:120])
        svc = {s.code: s for s in Service.objects.all()}
        all_machines = {c: list(Equipment.objects.filter(category=c).prefetch_related("compatible_tractors").order_by("code"))
                        for c in ["tractor", "rotavator", "seed_drill", "combine_harvester", "straw_reaper", "small_tool"]}
        live_machines = {c: [m for m in ms if m.status == "available"] for c, ms in all_machines.items()}
        operators = list(Operator.objects.filter(is_active=True))
        busy, n = {}, 0

        def qty_for(service):
            return {"hour": rng.randint(2, 6), "acre": rng.randint(3, 12), "day": rng.randint(1, 3)}[service.billing_unit]

        # 1) Completed jobs over the last 3 weeks, with invoices and a mix of payment states -------------
        pay_pattern = ["full_cash", "partial", "full_upi", "none", "partial", "full_cash", "none", "partial", "full_upi",
                       "full_cash", "none", "partial", "full_upi", "partial"]
        codes = ["tractor-rotavator", "seed-drilling", "combine-harvesting", "small-tools", "straw-reaping"]
        for k, pattern in enumerate(pay_pattern):
            n += 1
            service = svc[codes[k % len(codes)]]
            day = today - timedelta(days=2 + k * 1 + (k // 3))
            farmer = farmers[(k * 7) % len(farmers)]
            created = self.local(day - timedelta(days=3), 10)
            quantity = qty_for(service)
            booking = self.new_booking(n, farmer, service, day, quantity, created,
                                       "Demo scenario: completed job, partially paid invoice" if k == 1 else "")
            start = self.local(day, 7 + (k % 3))
            if not self.place(booking, start, busy, all_machines, operators):
                continue
            booking_services.start_booking(booking, meter_start=D("100.0"))
            actual = D(quantity) if service.billing_unit == "day" else (D(quantity) * D(str(rng.choice([0.9, 1.0, 1.0, 1.1])))).quantize(D("0.5"))
            actual = max(actual, D("0.5"))
            end = start + timedelta(hours=float(booking.estimated_duration_hours))
            booking_services.complete_booking(
                booking, actual_quantity=actual, actual_start=start, actual_end=end,
                meter_start=D("100.0") if service.billing_unit != "day" else None,
                meter_end=D("100.0") + D(str(booking.estimated_duration_hours)) if service.billing_unit != "day" else None,
                completion_notes="Area confirmed by farmer on screen.")
            Booking.objects.filter(pk=booking.pk).update(started_at=start, completed_at=end)
            invoice = booking.invoice
            Invoice.objects.filter(pk=invoice.pk).update(created_at=end)
            paid_at = end + timedelta(days=1)
            if pattern in ("full_cash", "full_upi"):
                method = "cash" if pattern == "full_cash" else "upi"
                record_payment(invoice, amount=invoice.total_amount, method=method, paid_at=paid_at,
                               reference="" if method == "cash" else f"UPI{rng.randint(10**9, 10**10 - 1)}")
            elif pattern == "partial":
                record_payment(invoice, amount=(invoice.total_amount * D("0.4")).quantize(D("1")), method="cash", paid_at=paid_at)

        # 2) Today's operations (fixed start times, some already running) ------------------------------
        todays = [("tractor-rotavator", 4, 7, 0), ("seed-drilling", 6, 8, 0), ("tractor-rotavator", 3, 9, 30),
                  ("straw-reaping", 8, 10, 0), ("small-tools", 1, 7, 0)]
        for k, (code, quantity, hour, minute) in enumerate(todays):
            n += 1
            booking = self.new_booking(n, farmers[40 + k], svc[code], today, quantity, self.now - timedelta(days=2, hours=k))
            start = self.local(today, hour, minute)
            plan = self.place(booking, start, busy, live_machines, operators)
            if plan and plan.start <= self.now:
                booking_services.start_booking(booking, meter_start=D("250.0"))

        # 3) The only working combine is booked today and tomorrow (12 h jobs) -> sets up an unschedulable request
        for k, offset in enumerate([0, 1]):
            n += 1
            booking = self.new_booking(n, farmers[60 + k], svc["combine-harvesting"], today + timedelta(days=offset), 18,
                                       self.now - timedelta(days=3), "Large harvest job")
            self.place(booking, self.local(today + timedelta(days=offset), 6), busy, live_machines, operators)

        # 4) Upcoming requests that the REAL scheduler places (earliest feasible slot, FCFS) -----------
        upcoming = [("seed-drilling", 8, 1), ("tractor-rotavator", 5, 1), ("seed-drilling", 5, 2), ("tractor-rotavator", 3, 2),
                    ("straw-reaping", 6, 3), ("small-tools", 2, 2), ("seed-drilling", 10, 3), ("tractor-rotavator", 4, 4)]
        for k, (code, quantity, offset) in enumerate(upcoming):
            n += 1
            self.new_booking(n, farmers[80 + k], svc[code], today + timedelta(days=offset), quantity,
                             self.now - timedelta(days=1, hours=10 - k))
        for booking in Booking.objects.filter(notes__startswith=MARK, status="pending", requested_date__gt=today).order_by("created_at"):
            scheduler.allocate_booking(booking)

        # 5) Pending queue left for the live demo ------------------------------------------------------
        n += 1
        self.new_booking(n, farmers[100], svc["seed-drilling"], today + timedelta(days=1), 6, self.now - timedelta(hours=9),
                         "Demo scenario: pending seed-drill booking that CAN be scheduled")
        n += 1
        self.new_booking(n, farmers[101], svc["combine-harvesting"], today, 15, self.now - timedelta(hours=8),
                         "Demo scenario: CANNOT be scheduled - one harvester in maintenance, the other fully booked",
                         needed_by=today + timedelta(days=1))
        for k, (code, quantity, offset) in enumerate([("tractor-rotavator", 3, 3), ("small-tools", 1, 1), ("seed-drilling", 4, 5),
                                                      ("straw-reaping", 5, 4), ("tractor-rotavator", 6, 6)]):
            n += 1
            self.new_booking(n, farmers[105 + k], svc[code], today + timedelta(days=offset), quantity, self.now - timedelta(hours=6 - k))

        # 6) Two cancellations ------------------------------------------------------------------------
        for k in range(2):
            n += 1
            b = self.new_booking(n, farmers[112 + k], svc["tractor-rotavator"], today + timedelta(days=2 + k), 3, self.now - timedelta(days=1))
            booking_services.cancel_booking(b)
