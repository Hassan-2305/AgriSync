"""
python manage.py seed_followups

Harvest -> residue management demo data (idempotent). Creates the straw-reaper recommendation for every already-completed
combine-harvester booking and confirms one of them, so both the 'recommended' and 'confirmed' states show in the demo.
"""
from django.core.management.base import BaseCommand

from accounts.models import User
from bookings import followups
from bookings.models import Booking, FollowUp


class Command(BaseCommand):
    help = "Create harvest follow-up recommendations for completed combine bookings and confirm one (idempotent)."

    def handle(self, *args, **opts):
        harvests = (Booking.objects.filter(status=Booking.Status.COMPLETED, actual_quantity__isnull=False)
                    .select_related("service").order_by("completed_at", "id"))
        made = sum(1 for b in harvests if followups.is_harvest(b.service) and not hasattr(b, "followup") and followups.recommend_followup(b))
        if not FollowUp.objects.filter(status=FollowUp.Status.CONFIRMED).exists():
            pick = FollowUp.objects.filter(status=FollowUp.Status.RECOMMENDED).order_by("-created_at", "-id").first()
            if pick:
                manager = User.objects.filter(role="manager").order_by("id").first()
                booking = followups.confirm_followup(pick, manager)
                self.stdout.write(f"confirmed one follow-up -> {booking.reference}")
        self.stdout.write(self.style.SUCCESS(
            f"follow-ups: +{made} recommended, total {FollowUp.objects.count()} "
            f"({FollowUp.objects.filter(status='confirmed').count()} confirmed)"))
