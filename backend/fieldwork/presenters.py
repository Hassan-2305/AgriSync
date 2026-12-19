"""Read shapes. The operator shape deliberately contains NO rates, amounts or invoice data."""
from django.db.models import Sum

from .models import FuelLog, JobExecution


def _maps_url(lat, lon):
    return f"https://www.openstreetmap.org/?mlat={lat}&mlon={lon}#map=16/{lat}/{lon}" if lat is not None and lon is not None else None


def photo_json(p):
    return {"id": p.id, "url": p.image.url, "kind": p.kind, "taken_at": p.taken_at}


def execution_for_operator(execution):
    if execution is None:
        return None
    open_pause = next((d for d in execution.downtimes.all() if d.is_open), None)
    fuel = execution.booking.fuel_logs.all()
    return {
        "status": execution.status, "start_at": execution.start_at, "end_at": execution.end_at,
        "meter_start": execution.meter_start, "meter_end": execution.meter_end, "actual_acres": execution.actual_acres,
        "engine_hours": execution.engine_hours, "productive_hours": execution.productive_hours,
        "downtime_hours": execution.downtime_hours,
        "downtime_minutes_closed": sum(d.minutes for d in execution.downtimes.all() if not d.is_open),
        "paused_since": open_pause.started_at if open_pause else None,
        "pause_reason": open_pause.reason if open_pause else "",
        "photos": [photo_json(p) for p in execution.photos.all()],
        "fuel_litres": sum((f.litres for f in fuel), 0),
        "farmer_confirmed": execution.farmer_confirmed, "confirmed_by_name": execution.confirmed_by_name,
        "needs_review": execution.needs_review,
        "review_note": "Waiting for the office to confirm the area." if execution.needs_review else "",
    }


def job_for_operator(booking):
    """booking must come with farmer__village, service, field__village, reservations, execution prefetched (see views)."""
    field = booking.field
    execution = getattr(booking, "execution", None) if hasattr(booking, "execution") else None
    machines = [r.equipment for r in booking.reservations.all() if r.equipment_id]
    return {
        "id": booking.id, "reference": booking.reference, "status": booking.status,
        "service": {"name": booking.service.name, "unit": booking.service.billing_unit},
        "quantity": booking.quantity, "scheduled_start": booking.scheduled_start, "scheduled_end": booking.scheduled_end,
        "farmer": {"name": booking.farmer.name, "phone": booking.farmer.phone, "village": booking.farmer.village.name},
        "field": ({
            "id": field.id, "name": field.name, "village": field.village.name, "crop": field.crop,
            "latitude": field.latitude, "longitude": field.longitude,
            "maps_url": _maps_url(field.latitude, field.longitude),
            "declared_acres": field.declared_acres,
            "declared_text": f"{field.original_area} {field.original_unit.name.lower()} (about {field.declared_acres} acres)",
        } if field else None),
        "equipment": [{"id": m.id, "code": m.code, "name": m.name, "category": m.category} for m in machines],
        "notes": booking.notes,
        "execution": execution_for_operator(execution),
    }


def execution_for_manager(execution):
    booking = execution.booking
    invoice = getattr(booking, "invoice", None)
    from .services import authorised_quantity

    return {
        "id": execution.id, "booking": booking.id, "reference": booking.reference, "status": execution.status,
        "farmer_name": booking.farmer.name, "village": booking.farmer.village.name,
        "service": booking.service.name, "billing_unit": booking.service.billing_unit,
        "operator": execution.operator.name if execution.operator else None,
        "equipment": f"{execution.equipment.code} {execution.equipment.name}" if execution.equipment else None,
        "start_at": execution.start_at, "end_at": execution.end_at,
        "meter_start": execution.meter_start, "meter_end": execution.meter_end,
        "actual_acres": execution.actual_acres, "booked_quantity": booking.quantity,
        "engine_hours": execution.engine_hours, "productive_hours": execution.productive_hours,
        "downtime_hours": execution.downtime_hours, "billable_hours": execution.billable_hours,
        "approved_hours": execution.approved_hours, "approved_acres": execution.approved_acres,
        "authorised_quantity": authorised_quantity(execution),
        "reference_acres": execution.reference_acres, "area_difference_pct": execution.area_difference_pct,
        "needs_review": execution.needs_review, "review_reason": execution.review_reason,
        "notes": execution.notes, "downtime_reason": execution.downtime_reason,
        "downtimes": [{"id": d.id, "minutes": d.minutes, "reason": d.reason, "billable": d.billable,
                       "started_at": d.started_at, "ended_at": d.ended_at} for d in execution.downtimes.all()],
        "photos": [photo_json(p) for p in execution.photos.all()],
        "farmer_confirmed": execution.farmer_confirmed, "confirmed_by_name": execution.confirmed_by_name,
        "confirmed_at": execution.confirmed_at,
        "signature_url": execution.signature_data.url if execution.signature_data else None,
        "verified_at": execution.verified_at, "verification_note": execution.verification_note,
        "invoice": ({"id": invoice.id, "reference": invoice.reference, "total_amount": invoice.total_amount,
                     "status": invoice.status} if invoice else None),
        "agreed_rate": booking.agreed_rate,
    }


def fuel_json(log, flags=None, manager=True):
    data = {
        "id": log.id, "equipment": log.equipment_id, "equipment_label": f"{log.equipment.code} {log.equipment.name}",
        "booking": log.booking_id, "booking_reference": log.booking.reference if log.booking_id else None,
        "operator": log.operator.name if log.operator_id else None, "filled_at": log.filled_at, "litres": log.litres,
        "meter_reading": log.meter_reading, "receipt_url": log.receipt_photo.url if log.receipt_photo else None,
        "receipt_reference": log.receipt_reference, "notes": log.notes,
    }
    if manager:
        data.update({"cost_per_litre": log.cost_per_litre, "total_cost": log.total_cost, "review_status": log.review_status,
                     "review_note": log.review_note, "flags": flags or []})
    return data
