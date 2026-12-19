"""Synthetic demo data for the scheduling area: a few operator leaves. Idempotent; run after seed_demo."""
from datetime import timedelta

from django.core.management.base import BaseCommand
from django.utils import timezone

from equipment.models import Operator
from scheduling.models import Reservation
from scheduling.models import OperatorLeave, SchedulingConfig

# (operator index in name order, start offset days, length days, reason) - all SYNTHETIC
LEAVES = [
    (0, 1, 2, "Family wedding"),
    (2, 3, 1, "Sowing own field"),
    (4, 5, 3, "Festival leave"),
]


class Command(BaseCommand):
    help = "Create demo operator leaves relative to today (synthetic data, safe to run twice)."

    def handle(self, *args, **options):
        SchedulingConfig.load()
        operators = list(Operator.objects.filter(is_active=True).order_by("name"))
        today = timezone.localdate()
        made = 0
        for idx, start, length, reason in LEAVES:
            if idx >= len(operators):
                continue
            first, last = today + timedelta(days=start), today + timedelta(days=start + length - 1)
            # Never put someone on leave on a day they already hold a job (that would make the demo contradict itself):
            # take the first operator, from idx on, with no reservation in the window.
            chosen = operators[idx]
            for step in range(len(operators)):
                cand = operators[(idx + step) % len(operators)]
                if not Reservation.objects.filter(operator=cand, start__date__lte=last, end__date__gte=first).exists():
                    chosen = cand
                    break
            _, created = OperatorLeave.objects.get_or_create(
                operator=chosen, start_date=first, defaults=dict(end_date=last, reason=reason))
            made += created
        self.stdout.write(self.style.SUCCESS(f"Scheduling demo data ready ({made} new leaves). Data is synthetic."))
