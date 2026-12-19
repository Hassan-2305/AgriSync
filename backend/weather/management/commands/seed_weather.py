"""
python manage.py seed_weather [--simulate]

Idempotent. Creates the configurable rainfall rules (soybean 100 mm / 7 days, editable) and fills in APPROXIMATE
village-centre coordinates for villages that have none (needed for weather and the map). Coordinates are approximate,
synthetic demo data. --simulate adds ONE clearly labelled SIMULATED weather override (never created otherwise).
"""
from django.core.management.base import BaseCommand

from farmers.models import Village
from weather.models import WeatherRule, WeatherSetting, WeatherSimulation

# Approximate village-centre points near Indore (demo data; fill only when empty).
APPROX = {"Sanwer": (22.9760, 75.8280), "Depalpur": (22.8500, 75.5400), "Mhow": (22.5530, 75.7610),
          "Betma": (22.6770, 75.6190), "Gautampura": (22.8000, 75.6500), "Kanadiya": (22.7600, 75.9200),
          "Hatod": (22.8400, 75.7300), "Banganga": (22.7400, 75.9000), "Rau": (22.6400, 75.8000),
          "Simrol": (22.5600, 75.9100)}
RULES = [("soybean", 7, 100), ("wheat", 7, 40), ("maize", 7, 80)]


class Command(BaseCommand):
    help = "Seed weather rules and approximate village coordinates (synthetic demo data)."

    def add_arguments(self, parser):
        parser.add_argument("--simulate", action="store_true", help="Also create one SIMULATED override for the first village")

    def handle(self, *args, **opts):
        for crop, days, mm in RULES:
            WeatherRule.objects.get_or_create(crop=crop, defaults={"accumulation_days": days, "rainfall_threshold_mm": mm,
                                                                    "notes": "Configurable demo rule, not agronomic advice."})
        WeatherSetting.get()
        filled = 0
        for v in Village.objects.filter(latitude__isnull=True):
            if v.name in APPROX:
                v.latitude, v.longitude = APPROX[v.name]
                v.save(update_fields=["latitude", "longitude"])
                filled += 1
        self.stdout.write(f"Rules ready, {filled} village coordinates filled (approximate).")
        if opts["simulate"]:
            v = Village.objects.order_by("name").first()
            if v and not WeatherSimulation.objects.filter(village=v, label__startswith="SIMULATED").exists():
                WeatherSimulation.objects.create(village=v, label="SIMULATED demo: 112 mm accumulated", accumulated_mm=112)
                self.stdout.write(f"Created SIMULATED override for {v.name}.")
