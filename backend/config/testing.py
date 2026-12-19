"""Small helpers that build test data (kept dumb on purpose: plain functions, no factory library)."""
from datetime import timedelta
from decimal import Decimal as D

from django.utils import timezone

from accounts.models import User
from bookings.models import Service
from bookings.services import create_booking
from equipment.models import Equipment, Operator
from farmers.models import Farmer, LandUnit, Village


def make_users():
    manager = User.objects.create_user("mgr", password="pw12345!", role="manager")
    op_user = User.objects.create_user("op", password="pw12345!", role="operator")
    return manager, op_user


def make_farmer(phone="9876543210", name="Test Farmer"):
    village, _ = Village.objects.get_or_create(name="Sanwer")
    acre, _ = LandUnit.objects.get_or_create(code="acre", defaults=dict(name="Acre", acres_per_unit=D("1")))
    return Farmer.objects.create(name=name, phone=phone, village=village, land_area=D("5"), land_unit=acre)


def make_services():
    """The four rates from the problem statement + straw reaping."""
    def svc(code, name, unit, price, cats, skill, rate=None):
        return Service.objects.create(code=code, name=name, billing_unit=unit, unit_price=D(price),
                                      required_categories=cats, operator_skill=skill, acres_per_hour=rate)
    return {
        "rotavator": svc("rot", "Tractor + Rotavator", "hour", 1000, ["tractor", "rotavator"], "tractor"),
        "seed": svc("seed", "Seed Drill", "acre", 900, ["tractor", "seed_drill"], "seed_drill", D("2")),
        "combine": svc("comb", "Combine Harvester", "acre", 2000, ["combine_harvester"], "combine_harvester", D("1.5")),
        "tools": svc("tool", "Small Tools", "day", 300, ["small_tool"], ""),
    }


def make_fleet():
    """1 tractor, 1 compatible seed drill, 1 rotavator, 1 combine, 1 small tool, 1 seed-drill operator."""
    tractor = Equipment.objects.create(code="TR-T1", name="Test tractor", category="tractor", engine_hours=D("100"), next_service_hours=D("500"))
    seed_drill = Equipment.objects.create(code="SD-T1", name="Test seed drill", category="seed_drill")
    seed_drill.compatible_tractors.add(tractor)
    rotavator = Equipment.objects.create(code="RT-T1", name="Test rotavator", category="rotavator")
    rotavator.compatible_tractors.add(tractor)
    combine = Equipment.objects.create(code="HC-T1", name="Test combine", category="combine_harvester")
    tool = Equipment.objects.create(code="ST-T1", name="Test sprayer", category="small_tool")
    operator = Operator.objects.create(name="Test Operator", skills=["tractor", "seed_drill", "combine_harvester"],
                                       shift_start="06:00", shift_end="18:00")
    return dict(tractor=tractor, seed_drill=seed_drill, rotavator=rotavator, combine=combine, tool=tool, operator=operator)


def tomorrow():
    return timezone.localdate() + timedelta(days=1)


def book(farmer, service, quantity, day=None, **kwargs):
    return create_booking(farmer=farmer, service=service, requested_date=day or tomorrow(), quantity=D(str(quantity)), **kwargs)
