"""Geo business logic: save field boundaries, compare declared vs mapped area, map overview, travel estimate."""
import math
from datetime import timedelta
from decimal import Decimal

from django.conf import settings
from django.db import DatabaseError, transaction
from django.db.models import Count, Sum
from django.utils import timezone

from bookings.models import Booking
from config.exceptions import BusinessError
from crm.models import FarmField
from geo import geometry as geom

LIVE_GPS_NOTICE = ("There is no live GPS tracking in KrishiFlow. Job and machine positions on the map are the SCHEDULED "
                   "field / village location, or the last location reported with a breakdown - never a live position.")


def discrepancy_threshold_pct():
    return float(getattr(settings, "GEO_DISCREPANCY_THRESHOLD_PCT", 10))


def compare_areas(declared, mapped):
    """Neutral comparison. Never implies wrongdoing: units like bigha vary by district and drawn outlines are approximate."""
    out = {"declared_acres": None if declared is None else float(declared),
           "mapped_acres": None if mapped is None else float(mapped),
           "difference_acres": None, "difference_pct": None, "threshold_pct": discrepancy_threshold_pct(),
           "needs_review": False, "message": "", "disclaimer": geom.DISCLAIMER}
    if declared in (None, 0) or mapped is None:
        out["message"] = "No boundary drawn yet." if mapped is None else "No recorded area to compare with."
        return out
    diff = float(mapped) - float(declared)
    pct = diff / float(declared) * 100
    out.update(difference_acres=round(diff, 2), difference_pct=round(pct, 1))
    if abs(pct) > out["threshold_pct"]:
        out["needs_review"] = True
        out["message"] = (f"The map estimate ({float(mapped):.2f} acres) differs from the recorded area "
                          f"({float(declared):.2f} acres) by {abs(pct):.0f}%. Suggested for manager review: either figure may "
                          "be right, as local land units and hand-drawn outlines are approximate.")
    else:
        out["message"] = "Map estimate and recorded area are within the review threshold."
    return out


def actual_acres_for_field(field):
    """Sum of actual_quantity on completed, acre-billed bookings for this field (real work records)."""
    agg = (Booking.objects.filter(field=field, status=Booking.Status.COMPLETED, service__billing_unit="acre",
                                  actual_quantity__isnull=False).aggregate(total=Sum("actual_quantity"), jobs=Count("id")))
    return float(agg["total"]) if agg["total"] is not None else None, agg["jobs"]


@transaction.atomic
def save_field_geometry(field_id, geojson):
    try:
        field = FarmField.objects.select_for_update().get(pk=field_id)
    except FarmField.DoesNotExist:
        raise BusinessError("Field not found.", code="not_found", status_code=404)
    try:
        poly = geom.validate_polygon(geojson)
    except geom.GeometryError as exc:
        raise BusinessError(str(exc), code="invalid_geometry", status_code=400)
    ring = poly["coordinates"][0]
    m2 = geom.polygon_area_m2(ring)
    field.geometry = poly
    field.mapped_acres = Decimal(str(round(geom.m2_to_acres(m2), 2)))
    lon, lat = geom.centroid(poly)
    field.latitude, field.longitude = Decimal(f"{lat:.6f}"), Decimal(f"{lon:.6f}")
    field.save(update_fields=["geometry", "mapped_acres", "latitude", "longitude"])
    return field


@transaction.atomic
def clear_field_geometry(field_id):
    try:
        field = FarmField.objects.select_for_update().get(pk=field_id)
    except FarmField.DoesNotExist:
        raise BusinessError("Field not found.", code="not_found", status_code=404)
    field.geometry = None
    field.mapped_acres = None
    field.save(update_fields=["geometry", "mapped_acres"])
    return field


def _f(v):
    return None if v is None else float(v)


def field_point(field):
    """(lat, lon, kind) best location of a field: stored point, boundary centroid, else the village centre."""
    if field.latitude is not None and field.longitude is not None:
        return float(field.latitude), float(field.longitude), "field"
    if field.geometry:
        lon, lat = geom.centroid(field.geometry)
        return lat, lon, "field"
    v = field.village
    if v.latitude is not None and v.longitude is not None:
        return float(v.latitude), float(v.longitude), "village_centre"
    return None, None, "unknown"


def field_payload(field, detail=False):
    lat, lon, kind = field_point(field)
    data = {
        "id": field.id, "name": field.name, "crop": field.crop, "is_active": field.is_active,
        "farmer": {"id": field.farmer_id, "name": field.farmer.name},
        "village": {"id": field.village_id, "name": field.village.name},
        "declared_acres": _f(field.declared_acres), "mapped_acres": _f(field.mapped_acres),
        "latitude": lat, "longitude": lon, "location_kind": kind, "geometry": field.geometry,
        "area_comparison": compare_areas(field.declared_acres, field.mapped_acres),
    }
    if detail:
        actual, jobs = actual_acres_for_field(field)
        data["actual_acres"] = actual
        data["actual_acres_jobs"] = jobs
        data["actual_acres_note"] = ("Total of actual quantity recorded on completed acre-billed jobs for this field. "
                                     "Repeat passes (e.g. ploughing then sowing) add up, so it can exceed the field size.")
        today = timezone.localdate()
        bookings = (Booking.objects.filter(field=field).select_related("service")
                    .order_by("-requested_date", "-id")[:40])
        data["previous_jobs"] = [_job_row(b) for b in bookings if b.status == Booking.Status.COMPLETED][:8]
        data["upcoming_bookings"] = [_job_row(b) for b in bookings
                                     if b.status in (Booking.Status.PENDING, Booking.Status.SCHEDULED, Booking.Status.IN_PROGRESS)][:8]
        data["disclaimer"] = geom.DISCLAIMER
        data["today"] = today.isoformat()
    return data


def _job_row(b):
    return {"id": b.id, "reference": b.reference, "service": b.service.name, "status": b.status,
            "requested_date": b.requested_date.isoformat(),
            "scheduled_start": b.scheduled_start.isoformat() if b.scheduled_start else None,
            "quantity": _f(b.quantity), "actual_quantity": _f(b.actual_quantity)}


def estimate_travel(a_lat, a_lon, b_lat, b_lon):
    """
    ESTIMATE only: straight-line (great-circle) distance divided by settings.TRAVEL_SPEED_KMPH.
    Not road routing - real road distance is usually longer.
    """
    la1, lo1, la2, lo2 = map(math.radians, (float(a_lat), float(a_lon), float(b_lat), float(b_lon)))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    km = 2 * 6371.0088 * math.asin(math.sqrt(h))
    speed = float(getattr(settings, "TRAVEL_SPEED_KMPH", 25)) or 25.0
    return {"distance_km": round(km, 2), "minutes": int(round(km / speed * 60)), "speed_kmph": speed,
            "method": "straight-line distance / average speed (estimate, not road routing)"}


def _breakdown_points():
    """Breakdown locations from the fleet app when it exists; degrade to an empty list otherwise."""
    try:
        from fleet.models import BreakdownIncident  # owned by the fleet engineer; may not exist yet
    except Exception:
        return [], False
    names = {f.name for f in BreakdownIncident._meta.get_fields()}
    lat_name = next((n for n in ("latitude", "lat") if n in names), None)
    lon_name = next((n for n in ("longitude", "lon", "lng") if n in names), None)
    if not (lat_name and lon_name):
        return [], True
    qs = BreakdownIncident.objects.all()
    if "equipment" in names:
        qs = qs.select_related("equipment")
    if "status" in names:
        qs = qs.exclude(status__in=["resolved", "closed", "cancelled"])
    out = []
    try:
        with transaction.atomic():  # savepoint: a missing table (migration not applied) must not poison the request
            incidents = list(qs.order_by("-pk")[:50])
    except DatabaseError:
        return [], False
    for inc in incidents:
        lat, lon = getattr(inc, lat_name, None), getattr(inc, lon_name, None)
        if lat is None or lon is None:
            continue
        eq = getattr(inc, "equipment", None)
        out.append({"id": inc.pk, "latitude": float(lat), "longitude": float(lon),
                    "equipment": getattr(eq, "name", None), "equipment_code": getattr(eq, "code", None),
                    "status": getattr(inc, "status", None), "severity": getattr(inc, "severity", None),
                    "reported_at": getattr(inc, "reported_at", None) and inc.reported_at.isoformat(),
                    "location_text": getattr(inc, "location_text", ""), "description": str(getattr(inc, "description", "") or "")[:200],
                    "location_basis": "last_reported"})
    return out, True


def map_overview(days=3):
    from equipment.models import Equipment
    from farmers.models import Village
    from scheduling.models import Reservation

    today = timezone.localdate()
    days = max(1, min(int(days), 14))
    end = today + timedelta(days=days)
    villages = list(Village.objects.all())

    demand = {}
    open_statuses = [Booking.Status.PENDING, Booking.Status.SCHEDULED, Booking.Status.IN_PROGRESS, Booking.Status.COMPLETED]
    for b in Booking.objects.filter(status__in=open_statuses).select_related("farmer", "field"):
        vid = b.field.village_id if b.field_id else b.farmer.village_id
        demand.setdefault(vid, {}).setdefault(b.status, 0)
        demand[vid][b.status] += 1

    fields_qs = FarmField.objects.filter(is_active=True).select_related("farmer", "village")
    field_status = {}
    for fid, st, n in (Booking.objects.filter(field__isnull=False).values_list("field_id", "status").annotate(n=Count("id"))):
        field_status.setdefault(fid, {})[st] = n
    fields = []
    for f in fields_qs:
        payload = field_payload(f)
        payload["bookings_by_status"] = field_status.get(f.id, {})
        fields.append(payload)

    jobs_qs = (Booking.objects.filter(status__in=[Booking.Status.SCHEDULED, Booking.Status.IN_PROGRESS],
                                      scheduled_start__date__gte=today - timedelta(days=1), scheduled_start__date__lte=end)
               .select_related("farmer__village", "field__village", "service").order_by("scheduled_start"))
    jobs = list(jobs_qs)
    res_by_booking = {}
    for r in Reservation.objects.filter(booking__in=[j.id for j in jobs]).select_related("equipment", "operator"):
        res_by_booking.setdefault(r.booking_id, []).append(r)

    job_points = []
    for b in jobs:
        lat = lon = None
        basis = "unknown"
        if b.field_id:
            lat, lon, k = field_point(b.field)
            basis = "scheduled_field" if k == "field" else "scheduled_village"
            village = b.field.village
        else:
            village = b.farmer.village
        if lat is None and village.latitude is not None:
            lat, lon, basis = float(village.latitude), float(village.longitude), "scheduled_village"
        if lat is None:
            continue
        rs = res_by_booking.get(b.id, [])
        job_points.append({
            "id": b.id, "reference": b.reference, "status": b.status, "service": b.service.name,
            "farmer": b.farmer.name, "village_id": village.id, "village": village.name, "field_id": b.field_id,
            "latitude": lat, "longitude": lon, "location_basis": basis,
            "scheduled_start": b.scheduled_start.isoformat() if b.scheduled_start else None,
            "scheduled_end": b.scheduled_end.isoformat() if b.scheduled_end else None,
            "urgency": b.urgency,
            "equipment": [{"code": r.equipment.code, "name": r.equipment.name} for r in rs if r.equipment_id],
            "operators": [r.operator.name for r in rs if r.operator_id],
        })
    breakdowns, fleet_ready = _breakdown_points()
    return {
        "generated_at": timezone.now().isoformat(), "window_days": days,
        "depot": {"name": settings.DEPOT_NAME, "latitude": settings.DEPOT_LAT, "longitude": settings.DEPOT_LON},
        "villages": [{"id": v.id, "name": v.name, "district": v.district,
                      "latitude": _f(v.latitude), "longitude": _f(v.longitude), "distance_km": _f(v.distance_km),
                      "bookings_by_status": demand.get(v.id, {}),
                      "open_demand": sum(demand.get(v.id, {}).get(s, 0) for s in ("pending", "scheduled", "in_progress"))}
                     for v in villages],
        "fields": fields, "jobs": job_points, "breakdowns": breakdowns,
        "meta": {"live_gps": False, "notice": LIVE_GPS_NOTICE, "fleet_breakdown_source": fleet_ready,
                 "equipment_total": Equipment.objects.count(), "disclaimer": geom.DISCLAIMER},
    }
