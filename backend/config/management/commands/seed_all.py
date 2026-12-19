"""
python manage.py seed_all [--skip-check]

One command that builds the whole synthetic demo, in dependency order, idempotently (each step is get_or_create style, so
running it twice changes nothing). Any extra `seed_*` command that another app adds later is picked up automatically
and run after the known ones. Ends with a row-count summary and the data-consistency check.

ALL DEMO DATA IS SYNTHETIC: invented names, phone numbers, readings and amounts.
"""
import time

from django.apps import apps
from django.core.management import call_command, get_commands
from django.core.management.base import BaseCommand, CommandError

ORDER = [
    "ensure_demo_users",   # manager / operator1 logins
    "seed_demo",           # villages, farmers, fleet, operators, bookings, invoices, payments
    "seed_crm",            # fields, crop records, groups, requests
    "seed_weather",        # rules, village coordinates
    "seed_scheduling",     # operator leaves
    "seed_fleet",          # parts, work orders, breakdowns
    "seed_toolrental",     # tool units + rentals
    "seed_fieldwork",      # executions, fuel logs, photos, sync conflicts
    "seed_finance",        # invoice terms, wages, equipment assets, subsidy
    "seed_followups",      # harvest -> straw-reaper follow-up recommendations
    "seed_platform",       # offline-sync conflicts for the manager review queue
]
NOT_STEPS = {"seed_all", "seed_scale"}  # seed_scale is opt-in (bulk mode)

SUMMARY = [  # (label, "app.Model")
    ("villages", "farmers.Village"), ("farmers", "farmers.Farmer"), ("fields", "crm.FarmField"),
    ("machines", "equipment.Equipment"), ("operators", "equipment.Operator"), ("bookings", "bookings.Booking"),
    ("reservations", "scheduling.Reservation"), ("invoices", "finance.Invoice"), ("payments", "finance.Payment"),
    ("requests", "crm.BookingRequest"), ("job executions", "fieldwork.JobExecution"), ("fuel logs", "fieldwork.FuelLog"),
    ("sync operations", "fieldwork.SyncOperation"), ("tool units", "toolrental.ToolUnit"), ("tool rentals", "toolrental.ToolRental"),
    ("work orders", "fleet.MaintenanceOrder"), ("breakdowns", "fleet.BreakdownIncident"), ("equipment assets", "finance.EquipmentAsset"),
    ("EMI rows", "finance.EmiPayment"), ("wage entries", "finance.WageEntry"),
]


def counts():
    out = {}
    for label, path in SUMMARY:
        try:
            out[label] = apps.get_model(path).objects.count()
        except LookupError:
            out[label] = None
    return out


def steps():
    available = {n for n, app in get_commands().items() if n.startswith("seed_") or n == "ensure_demo_users"}
    extras = sorted(n for n in available if n not in ORDER and n not in NOT_STEPS)
    return [n for n in ORDER if n in available] + extras, [n for n in ORDER if n not in available]


class Command(BaseCommand):
    help = "Run every demo seed command in dependency order (idempotent), then print counts and run the consistency check."

    def add_arguments(self, parser):
        parser.add_argument("--skip-check", action="store_true", help="Do not run check_demo_consistency at the end.")

    def handle(self, *args, **opts):
        todo, missing = steps()
        for name in missing:
            self.stdout.write(self.style.WARNING(f"skipped {name}: command not found"))
        before = counts()
        for name in todo:
            started = time.time()
            self.stdout.write(self.style.MIGRATE_HEADING(f"==> {name}"))
            try:
                call_command(name, stdout=self.stdout, stderr=self.stderr)
            except Exception as exc:  # name the failing step; later steps depend on earlier ones
                raise CommandError(f"{name} failed: {exc}") from exc
            self.stdout.write(f"    ({time.time() - started:.1f}s)")
        after = counts()
        self.stdout.write(self.style.SUCCESS("\nDemo data summary (synthetic):"))
        for label, n in after.items():
            if n is None:
                continue
            delta = n - (before.get(label) or 0)
            self.stdout.write(f"  {label:<18}{n:>6}" + (f"   (+{delta} this run)" if delta else ""))
        if not opts["skip_check"]:
            self.stdout.write("")
            try:
                call_command("check_demo_consistency", stdout=self.stdout, stderr=self.stderr)
            except SystemExit:  # report, but never stop the container from starting over a data warning
                self.stdout.write(self.style.WARNING("Consistency check found problems (see above); data was still seeded."))
