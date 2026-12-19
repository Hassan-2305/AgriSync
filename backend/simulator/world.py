"""Builders for the simulated world. Everything created here lives only inside the rolled-back transaction."""
from datetime import date, datetime, time, timedelta
from decimal import Decimal

from django.conf import settings
from django.utils import timezone

from bookings.models import Booking, Service
from bookings.services import create_booking
from config.exceptions import BusinessError
from crm.models import FarmField
from equipment.models import Category, Equipment, Operator
from farmers.models import Farmer, LandUnit, Village
from scheduling.models import OperatorLeave, Reservation

PREFIX = "[SIM] "
NAMES = [
    "Ramkishan Patel", "Sunita Bai", "Mohan Chouhan", "Geeta Devi", "Prakash Malviya", "Lata Verma", "Dilip Solanki",
    "Kamla Bai", "Naresh Jat", "Shobha Yadav", "Hariom Patidar", "Meena Rathore", "Bhagirath Mandloi", "Savita Dangi",
    "Raju Gurjar", "Pushpa Bai", "Santosh Malik", "Anita Chauhan", "Devilal Rawat", "Kanta Bai", "Manoj Thakur",
    "Rukmani Devi", "Gopal Sharma", "Nirmala Bai", "Vishnu Prasad", "Radha Bai", "Jagdish Parmar", "Sarla Devi",
    "Omprakash Nagar", "Champa Bai", "Balram Dhakad", "Usha Rani", "Kailash Bhil", "Mamta Bai", "Rajesh Soni",
    "Durga Bai", "Shyam Lal", "Indira Bai", "Fakira Solanki", "Tulsi Bai",
]


def tomorrow():
    return timezone.localdate() + timedelta(days=1)


def at(day, hh=0, mm=0):
    return timezone.make_aware(datetime.combine(day, time(hh, mm)))


def service(code):
    svc = Service.objects.filter(code=code).first()
    if svc is None:
        raise BusinessError(f"The service '{code}' is not configured in this system, so this scenario cannot run.", code="service_missing")
    return svc


def villages(sim, minimum=1):
    rows = list(Village.objects.filter(latitude__isnull=False, longitude__isnull=False).order_by("name"))
    if len(rows) < minimum:
        raise BusinessError("The simulator needs villages with coordinates (Villages / Weather setup).", code="villages_missing")
    return rows


def acre_unit():
    unit, _ = LandUnit.objects.get_or_create(code="acre", defaults=dict(name="Acre", acres_per_unit=Decimal("1")))
    return unit


def farmer(sim, idx, village, name=None, acres=5):
    name = name or NAMES[idx % len(NAMES)]
    return Farmer.objects.create(name=f"{PREFIX}{name}", phone=f"SIM-{idx:04d}", village=village,
                                 land_area=Decimal(str(acres)), land_unit=acre_unit(), notes="SIMULATED farmer (rolled back after the run)")


def field(sim, farmer_obj, village, acres):
    jitter = lambda: sim.rng.uniform(-0.02, 0.02)  # noqa: E731 - roughly +-2 km around the village centre
    return FarmField.objects.create(
        farmer=farmer_obj, name=f"{PREFIX}field", village=village, crop="soybean", original_area=Decimal(str(acres)),
        original_unit=acre_unit(), conversion_factor_used=Decimal("1"), declared_acres=Decimal(str(acres)),
        latitude=Decimal(str(round(float(village.latitude) + jitter(), 6))),
        longitude=Decimal(str(round(float(village.longitude) + jitter(), 6))))


def booking(sim, farmer_obj, svc, quantity, day, *, needed_by=None, urgency=0, reason="", hours_ago=None, field_obj=None, notes=""):
    b = create_booking(farmer=farmer_obj, service=svc, requested_date=day, quantity=Decimal(str(quantity)), needed_by=needed_by,
                       urgency=urgency, urgency_reason=reason, field=field_obj, allow_past=True, notes=notes or "SIMULATED request")
    if hours_ago is not None:
        Booking.objects.filter(pk=b.pk).update(created_at=sim.now - timedelta(hours=hours_ago))
    return Booking.objects.select_related("farmer__village", "field__village", "service").get(pk=b.pk)


def clear_calendar(sim):
    """
    Give the scenario an EMPTY calendar (inside the transaction only) so results are reproducible and not
    distorted by whatever jobs happen to be booked in the live system today. The live reservations come back
    untouched when the transaction is rolled back.
    """
    res = Reservation.objects.count()
    lv = OperatorLeave.objects.count()
    Reservation.objects.all().delete()
    OperatorLeave.objects.all().delete()
    sim.assume(f"The scenario starts from an empty calendar: {res} live reservation(s) and {lv} leave record(s) are hidden for the "
               "duration of the run only (the real fleet, operators and settings are used as they are).")


def weather_offline(sim):
    from weather.models import WeatherSetting
    row = WeatherSetting.get()
    if row.restrictions_enabled:
        row.restrictions_enabled = False
        row.save(update_fields=["restrictions_enabled"])
        sim.assume("Live weather restrictions were switched off inside the simulation so no forecast is fetched from the internet.")


def usable(machine):
    """Same rule the scheduler uses: status available AND fleet.is_allocatable (when that module exists)."""
    if machine.status != Equipment.Status.AVAILABLE:
        return False
    try:
        from fleet.services import is_allocatable
        return bool(is_allocatable(machine)[0])
    except ImportError:
        return True


def take_out_of_service(sim, category, n):
    """Capacity-removal control: mark the last `n` usable machines of a category out of service (inside the run only)."""
    if n <= 0:
        return []
    pool = [m for m in Equipment.objects.filter(category=category).order_by("code") if usable(m)]
    gone = pool[-n:] if n < len(pool) else pool
    for m in gone:
        m.status = Equipment.Status.OUT_OF_SERVICE
        m.save(update_fields=["status"])
    label = dict(Category.choices)[category].lower()
    sim.assume(f"{len(gone)} {label}(s) taken out of service for this run: {', '.join(m.code for m in gone)}.")
    return gone


def crew_for(svc, avoid_machine_ids=()):
    """Setup helper for 'past job' scenarios: a deterministic usable machine set + operator (labels only, no scheduling claim)."""
    chosen = []
    for cat in svc.required_categories:
        pool = [m for m in Equipment.objects.filter(category=cat).order_by("code").prefetch_related("compatible_tractors")
                if usable(m) and m.id not in avoid_machine_ids]
        pick = None
        for m in pool:
            tractors = [c for c in chosen if c.category == Category.TRACTOR]
            ok = all(t.id in {x.id for x in m.compatible_tractors.all()} for t in tractors) if m.category != Category.TRACTOR else True
            if ok:
                pick = m
                break
        if pick is None:
            raise BusinessError(f"No usable {dict(Category.choices)[cat].lower()} exists to set the scenario up.", code="fleet_missing")
        chosen.append(pick)
    # attachments must be compatible with the tractor chosen first: re-pick the tractor if needed
    tractors = [m for m in chosen if m.category == Category.TRACTOR]
    for att in (m for m in chosen if m.category != Category.TRACTOR):
        allowed = {t.id for t in att.compatible_tractors.all()}
        if any(t.id not in allowed for t in tractors):
            alt = next((t for t in Equipment.objects.filter(category=Category.TRACTOR).order_by("code") if usable(t) and t.id in allowed), None)
            if alt is None:
                raise BusinessError("No tractor compatible with the attachment is usable.", code="fleet_missing")
            chosen = [alt if m.category == Category.TRACTOR else m for m in chosen]
    operator = None
    if svc.operator_skill:
        operator = next((o for o in Operator.objects.filter(is_active=True).order_by("name") if svc.operator_skill in o.skills), None)
        if operator is None:
            raise BusinessError("No active operator with the right skill exists to set the scenario up.", code="fleet_missing")
    return chosen, operator


def place_job(b, machines, operator, start, end):
    """Write a job's reservations with the scheduler's own writer (setup for scenarios about work that already happened)."""
    from scheduling.engine import Plan
    from scheduling.scheduler import _save_plan
    _save_plan(b, Plan(start=start, end=end, equipment=list(machines), operator=operator))
    b.refresh_from_db()
    return b


def day_hours():
    return settings.SCHEDULE_DAY_END_HOUR - settings.SCHEDULE_DAY_START_HOUR
