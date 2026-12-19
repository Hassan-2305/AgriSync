"""
Harvest -> residue management. After a combine-harvester job is completed we RECOMMEND a straw-reaper booking
(farmers who burn stubble can lose Kisan Samman Nidhi and MSP sales). The manager confirms (creates a real booking)
or dismisses. Nothing is auto-scheduled.
"""
from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.utils import timezone
from rest_framework import status as http

from config.exceptions import BusinessError

from .models import Booking, FollowUp, Service

HARVEST_CATEGORY = "combine_harvester"
RESIDUE_CATEGORY = "straw_reaper"


def is_harvest(service):
    return HARVEST_CATEGORY in (service.required_categories or [])


def residue_service():
    """The active straw-reaper service (None when the business does not offer one)."""
    return Service.objects.filter(is_active=True, required_categories__contains=[RESIDUE_CATEGORY]).order_by("id").first()


def recommend_followup(booking):
    """Create the recommendation for a completed harvest booking. Idempotent (get_or_create); None if not applicable."""
    if booking.status != Booking.Status.COMPLETED or not is_harvest(booking.service) or not booking.actual_quantity:
        return None
    target = residue_service()
    if target is None or target.billing_unit != Service.Unit.ACRE:
        return None
    base = timezone.localtime(booking.completed_at).date() if booking.completed_at else timezone.localdate()
    followup, _ = FollowUp.objects.get_or_create(
        source_booking=booking,
        defaults=dict(target_service=target, recommended_quantity=booking.actual_quantity, recommended_date=base + timedelta(days=1)),
    )
    return followup


def availability_hint(booking):
    """INFORMATIONAL earliest-slot text (in-memory scheduler decision; nothing is reserved)."""
    try:
        from scheduling.engine import Context

        booking = Booking.objects.select_related("service", "farmer__village", "field__village").get(pk=booking.pk)
        decision = Context().decide(booking)
        if decision.ok and decision.plan:
            start = timezone.localtime(decision.plan.start)
            return f"Earliest slot: {start.strftime('%d %b %H:%M')}. Not reserved yet - schedule it from Scheduling."
        return f"No free slot right now ({decision.message}). Booking stays pending."
    except Exception:  # never let an informational preview break the confirmation
        return "Availability could not be checked; schedule it from Scheduling."


@transaction.atomic
def confirm_followup(followup, user, date=None, quantity=None):
    """Create the real straw-reaper booking (same farmer + field, price snapshot at today's service price). Idempotent."""
    from .services import create_booking

    followup = FollowUp.objects.select_for_update().select_related("source_booking__farmer", "target_service").get(pk=followup.pk)
    if followup.status == FollowUp.Status.CONFIRMED:
        return followup.created_booking
    if followup.status == FollowUp.Status.DISMISSED:
        raise BusinessError("This follow-up was dismissed.", code="invalid_transition")
    src = followup.source_booking
    booking = create_booking(
        farmer=src.farmer, service=followup.target_service, field=src.field,
        requested_date=date or max(followup.recommended_date, timezone.localdate()),
        quantity=Decimal(quantity) if quantity is not None else followup.recommended_quantity,
        notes=f"Residue management after harvest {src.reference}", agreed_rate=None,
    )
    followup.status, followup.created_booking = FollowUp.Status.CONFIRMED, booking
    followup.decided_by, followup.decided_at = user, timezone.now()
    followup.save(update_fields=["status", "created_booking", "decided_by", "decided_at"])
    return booking


@transaction.atomic
def dismiss_followup(followup, user, note=""):
    followup = FollowUp.objects.select_for_update().get(pk=followup.pk)
    if followup.status == FollowUp.Status.CONFIRMED:
        raise BusinessError("This follow-up is already confirmed and has a booking.", code="invalid_transition")
    if followup.status == FollowUp.Status.DISMISSED:
        return followup
    followup.status, followup.note = FollowUp.Status.DISMISSED, (note or "")[:250]
    followup.decided_by, followup.decided_at = user, timezone.now()
    followup.save(update_fields=["status", "note", "decided_by", "decided_at"])
    return followup


def coverage_summary():
    """Plain counts from real rows. Coverage % = acres of COMPLETED straw-reaper follow-up jobs / acres harvested."""
    from django.db.models import Count, Sum

    counts = {s: 0 for s in FollowUp.Status.values}
    for row in FollowUp.objects.values("status").annotate(n=Count("id")):
        counts[row["status"]] = row["n"]
    harvested = FollowUp.objects.aggregate(a=Sum("source_booking__actual_quantity"))["a"] or Decimal("0")
    done = FollowUp.objects.filter(created_booking__status=Booking.Status.COMPLETED).aggregate(a=Sum("created_booking__actual_quantity"))["a"] or Decimal("0")
    pct = round(float(done) / float(harvested) * 100, 1) if harvested else 0.0
    return {
        "total": sum(counts.values()), **counts,
        "acres_harvested": harvested, "acres_residue_completed": done, "coverage_percent": pct,
        "note": "Coverage = acres of completed straw-reaper follow-up jobs divided by acres harvested (from booking records).",
    }
