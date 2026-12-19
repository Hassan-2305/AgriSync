"""
python manage.py seed_platform   (run after seed_demo + seed_fieldwork; idempotent)

Two SYNTHETIC offline-sync conflicts so the manager Review queue (/review) has something real to show: the same kinds of
rows the sync endpoint stores when a phone replays an entry for a job the office has already closed. They use the exact
codes/messages of fieldwork.operations.detect_conflict. Nothing is applied to any job.
"""
import uuid
from datetime import timedelta

from django.core.management.base import BaseCommand
from django.utils import timezone

from accounts.models import User
from bookings.models import Booking
from fieldwork.models import JobExecution, SyncOperation
from fieldwork.services import jobs_for_operator

NS = uuid.UUID("6d3c1f0e-0000-4000-8000-00000000d3a0")


class Command(BaseCommand):
    help = "Create two synthetic offline-sync conflicts for the manager review queue (safe to run twice)."

    def handle(self, *args, **opts):
        user = User.objects.filter(username="operator1").first()
        op = getattr(user, "operator_profile", None) if user else None
        if op is None:
            self.stdout.write("seed_platform: no linked operator (run ensure_demo_users + seed_demo); nothing to do.")
            return
        jobs = list(jobs_for_operator(op).filter(status=Booking.Status.COMPLETED).order_by("-completed_at")[:2])
        made = 0
        for i, booking in enumerate(jobs):
            verified = JobExecution.objects.filter(booking=booking, status="verified").exists()
            if i == 0:
                kind, code = "pause", ("job_verified", "The office already verified this job; your offline entry was kept for review and not applied.") if verified \
                    else ("job_completed_by_office", "The office already completed this job; your offline entry was kept for review and not applied.")
                payload = {"reason": "Tractor stuck in wet soil"}
            else:
                kind, code = "complete", ("job_completed_by_office", "The office already completed this job; your offline entry was kept for review and not applied.")
                payload = {"actual_acres": "6.5", "meter_end": "412.0"}
            _, created = SyncOperation.objects.get_or_create(
                op_id=uuid.uuid5(NS, f"{booking.reference}-{kind}"),
                defaults=dict(user=user, type=kind, booking=booking, client_timestamp=timezone.now() - timedelta(hours=5 + i),
                              status=SyncOperation.Status.CONFLICT, code=code[0], message=code[1], result={"payload": payload}))
            made += created
        self.stdout.write(self.style.SUCCESS(f"Platform demo data ready ({made} new sync conflicts, synthetic)."))
