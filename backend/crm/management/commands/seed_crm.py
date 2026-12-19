"""
Synthetic CRM demo data (idempotent, deterministic). Run after seed_demo:
    python manage.py seed_crm
All names/phones/requests below are made up for demonstration.
"""
import random
from datetime import timedelta
from decimal import Decimal

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from accounts.models import User
from bookings.models import Service
from crm import services
from crm.models import BookingRequest, FarmField, FarmerGroup, FieldCropRecord, GroupMembership, GroupRate
from farmers.models import Farmer, Village

# Approximate village-centre coordinates around Indore (decimal degrees; estimates, not survey points).
VILLAGE_COORDS = {
    "Banganga": ("22.7106", "75.8500"), "Betma": ("22.6760", "75.6140"), "Depalpur": ("22.8470", "75.5420"),
    "Gautampura": ("22.8860", "75.6370"), "Hatod": ("22.8250", "75.7440"), "Kanadiya": ("22.7400", "75.9190"),
    "Mhow": ("22.5500", "75.7600"), "Rau": ("22.6450", "75.8040"), "Sanwer": ("22.9780", "75.8280"),
    "Simrol": ("22.5820", "75.9250"),
}
CROPS = ["soybean", "wheat", "gram"]
FIELD_NAMES = ["Home field", "River side", "Road plot"]
SEASON_FOR = {"soybean": "kharif", "wheat": "rabi", "gram": "rabi"}


class Command(BaseCommand):
    help = "Seed village coordinates, fields, crop history, farmer groups and a request inbox (synthetic)."

    @transaction.atomic
    def handle(self, *args, **opts):
        self.coords()
        self.fields()
        self.groups()
        self.requests()
        self.stdout.write(self.style.SUCCESS(
            f"CRM seed ready: {FarmField.objects.count()} fields, {FarmerGroup.objects.count()} groups, {BookingRequest.objects.count()} requests."))

    def coords(self):
        for name, (lat, lon) in VILLAGE_COORDS.items():
            Village.objects.filter(name=name, latitude__isnull=True).update(latitude=Decimal(lat), longitude=Decimal(lon))

    def fields(self):
        rng = random.Random(2026)
        year = timezone.localdate().year
        for farmer in Farmer.objects.select_related("village", "land_unit").order_by("id"):
            if farmer.pk % 10 in (3, 7, 9) or farmer.fields.exists() or farmer.land_area <= 0:
                continue  # roughly 70% of farmers have saved fields
            count = rng.choice([1, 1, 2, 3])
            total = farmer.land_area
            shares = [Decimal(rng.randint(2, 6)) for _ in range(count)]
            for i in range(count):
                area = max(Decimal("0.5"), (total * shares[i] / sum(shares)).quantize(Decimal("0.5")))
                factor, acres = services.snapshot_field_area(area=area, unit=farmer.land_unit, village=farmer.village)
                crop = rng.choice(CROPS)
                lat = farmer.village.latitude
                field = FarmField.objects.create(
                    farmer=farmer, name=FIELD_NAMES[i], village=farmer.village, crop=crop, original_area=area,
                    original_unit=farmer.land_unit, conversion_factor_used=factor, declared_acres=acres,
                    latitude=(lat + Decimal(rng.randint(-60, 60)) / Decimal(10000)) if lat is not None else None,
                    longitude=(farmer.village.longitude + Decimal(rng.randint(-60, 60)) / Decimal(10000)) if lat is not None else None,
                )
                for back, season in ((1, "kharif"), (1, "rabi"), (2, "kharif")):
                    c = rng.choice(CROPS)
                    FieldCropRecord.objects.get_or_create(field=field, season=SEASON_FOR[c], year=year - back,
                                                          defaults={"crop": c})

    def groups(self):
        seed = Service.objects.filter(code="seed-drilling").first()
        today = timezone.localdate()
        for name, village_name in (("Sanwer Kisan Mandal", "Sanwer"), ("Depalpur Farmers Group", "Depalpur"), ("Mhow Wheat Growers", "Mhow")):
            village = Village.objects.filter(name=village_name).first()
            if not village:
                continue
            group, created = FarmerGroup.objects.get_or_create(name=name, defaults={"village": village, "notes": "Demo group (synthetic)."})
            members = list(Farmer.objects.filter(village=village, is_active=True).order_by("id")[:6])
            for m in members:
                GroupMembership.objects.get_or_create(group=group, farmer=m)
            if members and not group.representative_id:
                group.representative = members[0]
                group.save(update_fields=["representative"])
            if seed and created and name == "Sanwer Kisan Mandal":
                GroupRate.objects.create(group=group, service=seed, unit_price=(seed.unit_price * Decimal("0.9")).quantize(Decimal("0.01")),
                                         valid_from=today - timedelta(days=30), valid_to=today + timedelta(days=150),
                                         note="Season agreement: 10% below list price")

    def requests(self):
        manager = User.objects.filter(role="manager").first()
        today = timezone.localdate()
        svc = {s.code: s for s in Service.objects.all()}
        farmers = list(Farmer.objects.select_related("village").filter(is_active=True).order_by("id")[:40])
        if not svc or not farmers:
            return
        grp = FarmerGroup.objects.filter(name="Sanwer Kisan Mandal").first()
        group_members = list(grp.memberships.select_related("farmer")[:3]) if grp else []
        S = BookingRequest.Source
        rows = [
            # (tag, source, status, farmer index or None, name, phone, village, service code, qty, unit, days ahead, note)
            ("d01", S.MISSED_CALL, "new", None, "", "9893000101", None, None, None, "", None, "Missed call at 6:40 am, not called back yet"),
            ("d02", S.MISSED_CALL, "new", None, "", "9893000102", None, None, None, "", None, "Two missed calls in a row"),
            ("d03", S.MISSED_CALL, "follow_up", None, "", "9893000103", "Rau", None, None, "", None, "Called back, no answer. Try after 5 pm"),
            ("d04", S.PHONE_CALL, "new", 0, "", "", None, "seed-drilling", "8", "bigha", 3, "Wants soybean sowing before the next rain"),
            ("d05", S.PHONE_CALL, "contacted", 1, "", "", None, "tractor-rotavator", "3", "hours", 2, "Field preparation, confirmed the date on phone"),
            ("d06", S.WHATSAPP, "new", None, "Mohan Yadav", "9893000106", "Hatod", "combine-harvesting", "5", "acre", 12, "Message: gram harvest, asks the price"),
            ("d07", S.WALK_IN, "follow_up", 2, "", "", None, "small-tools", "2", "days", 5, "Needs sprayer, will confirm tomorrow"),
            ("d08", S.PHONE_CALL, "closed", None, "Suresh Patidar", "9893000108", "Mhow", "straw-reaping", "4", "acre", 20, "Found another provider, closed"),
            ("d09", S.PHONE_CALL, "new", None, "Kamla Bai", "9893000109", "Betma", "seed-drilling", "3", "acre", 4, "New caller, not yet a registered farmer"),
            ("d10", S.VILLAGE_REP, "contacted", 3, "", "", None, "combine-harvesting", "10", "acre", 15, "Sarpanch asks for two machines, pricing shared"),
            ("d11", S.PHONE_CALL, "converted", 4, "", "", None, "tractor-rotavator", "2", "hours", 6, "Converted straight from the inbox"),
            ("d12", S.FARMER_GROUP, "new", "group", "", "", None, "seed-drilling", None, "acre", 7, "Representative booking for three members"),
        ]
        for tag, source, status, fi, name, phone, village_name, scode, qty, unit, days, note in rows:
            marker = f"[demo {tag}] {note}"
            if BookingRequest.objects.filter(notes=marker).exists():
                continue
            kwargs = dict(source=source, caller_name=name, phone=phone, notes=marker, quantity_unit=unit,
                          quantity=Decimal(qty) if qty else None, required_date=today + timedelta(days=days) if days else None,
                          service=svc.get(scode) if scode else None)
            if village_name:
                kwargs["village"] = Village.objects.filter(name=village_name).first()
            if fi == "group":
                if not group_members:
                    continue
                kwargs.update(group=grp, caller_name=grp.representative.name if grp.representative else "Representative",
                              group_items=[{"farmer": m.farmer_id, "quantity": str(q)} for m, q in zip(group_members, (2, 3, 1))])
            elif fi is not None:
                f = farmers[fi]
                kwargs.update(farmer=f, village=f.village, caller_name=f.name, phone=f.phone)
            req = services.create_request(actor=manager, **kwargs)
            if status == "converted":
                services.convert_request(req, actor=manager)
            elif status != "new":
                services.change_status(req, status, actor=manager, note="Demo status update")
