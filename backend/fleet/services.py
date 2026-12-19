"""
Fleet business rules: maintenance status, allocation gate, work orders, spare parts, breakdown reporting.
Views call these functions; multi-row changes run in transaction.atomic() with rows locked in a fixed order
(equipment, then parts by id).
"""
import os
from dataclasses import dataclass
from decimal import Decimal

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import status as http

from config.exceptions import BusinessError
from equipment.models import Equipment

from .models import (
    BreakdownIncident, MaintenanceOrder, MaintenanceOrderPart, SparePart, StockMovement,
)

D = Decimal


# ------------------------------------------------------------------ configuration (env-overridable)
def _num(name, default):
    try:
        return D(os.environ.get(name, default))
    except Exception:  # noqa: BLE001 - bad env value falls back to the default
        return D(default)


def warning_hours():
    return _num("FLEET_SERVICE_WARNING_HOURS", "50")


def warning_percent():
    return _num("FLEET_SERVICE_WARNING_PERCENT", "10")


def due_grace_hours():
    """Within this many hours past the service point a machine is 'service due'; beyond it, 'overdue'."""
    return _num("FLEET_SERVICE_DUE_GRACE_HOURS", "5")


STATUS_LABELS = {
    "healthy": "Healthy", "service_approaching": "Service approaching", "service_due": "Service due",
    "service_overdue": "Service overdue", "breakdown": "Breakdown", "under_repair": "Under repair",
    "out_of_service": "Out of service",
}


# ------------------------------------------------------------------ maintenance status
def approaching_threshold(equipment):
    """Remaining hours at which 'service approaching' starts: the larger of N hours or P% of the service interval."""
    threshold = warning_hours()
    if equipment.service_interval_hours:
        threshold = max(threshold, equipment.service_interval_hours * warning_percent() / 100)
    return threshold


def maintenance_status(equipment):
    """Computed from the ACTUAL engine hours and the machine status (never stored)."""
    s = equipment.status
    if s == Equipment.Status.BREAKDOWN:
        return "breakdown"
    if s in (Equipment.Status.UNDER_REPAIR, Equipment.Status.MAINTENANCE):
        return "under_repair"
    if s == Equipment.Status.OUT_OF_SERVICE:
        return "out_of_service"
    remaining = equipment.hours_to_service
    if remaining is None:
        return "healthy"
    if remaining <= -due_grace_hours():
        return "service_overdue"
    if remaining <= 0:
        return "service_due"
    if remaining <= approaching_threshold(equipment):
        return "service_approaching"
    return "healthy"


def hours_overdue(equipment):
    remaining = equipment.hours_to_service
    return -remaining if remaining is not None and remaining < 0 else D(0)


def service_progress_pct(equipment):
    """How much of the current service interval has been used (0-100+), None without a meter or interval."""
    if equipment.engine_hours is None or equipment.next_service_hours is None:
        return None
    interval = equipment.service_interval_hours
    if not interval and equipment.last_service_hours is not None:
        interval = equipment.next_service_hours - equipment.last_service_hours
    if not interval or interval <= 0:
        return None
    used = interval - (equipment.next_service_hours - equipment.engine_hours)
    return float(max(D(0), used) / interval * 100)


def is_allocatable(equipment):
    """(ok, plain reason). The scheduler calls this before offering a machine for a job."""
    if equipment.status != Equipment.Status.AVAILABLE:
        return False, f"{equipment.code} is {equipment.get_status_display().lower()}, so it cannot be booked."
    if equipment.mandatory_service_block:
        over = hours_overdue(equipment)
        if over > equipment.service_block_margin_hours:
            return False, (f"{equipment.code} is {over:.0f} engine hours past its service point "
                           f"(mandatory block applies after {equipment.service_block_margin_hours:.0f} h); service it first.")
    return True, ""


# ------------------------------------------------------------------ stock
def _lock_parts(part_ids):
    return {p.id: p for p in SparePart.objects.select_for_update().filter(id__in=part_ids).order_by("id")}


def _move(part, qty, kind, by=None, order=None, note=""):
    """Apply one signed movement to an ALREADY LOCKED part row."""
    if part.stock + qty < 0:
        raise BusinessError(
            f"Only {part.stock} x {part.name} in stock; cannot remove {-qty}.", code="insufficient_stock",
            details={"part": part.id, "sku": part.sku, "in_stock": part.stock, "requested": -qty})
    part.stock += qty
    part.save(update_fields=["stock"])
    return StockMovement.objects.create(part=part, quantity=qty, kind=kind, work_order=order, note=note, by=by)


@transaction.atomic
def add_stock(part_id, quantity, by=None, note=""):
    if int(quantity) <= 0:
        raise BusinessError("Quantity must be at least 1.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    part = _lock_parts([part_id])[int(part_id)]
    return _move(part, int(quantity), StockMovement.Kind.IN, by, note=note or "Stock received")


@transaction.atomic
def consume_part(part_id, quantity, by=None, order=None, note=""):
    if int(quantity) <= 0:
        raise BusinessError("Quantity must be at least 1.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    part = _lock_parts([part_id])[int(part_id)]
    return _move(part, -int(quantity), StockMovement.Kind.CONSUME, by, order, note or "Used")


@transaction.atomic
def adjust_stock(part_id, new_count, by=None, note=""):
    """Stock-take correction: set the shelf count; records the signed difference."""
    if int(new_count) < 0:
        raise BusinessError("Stock cannot be negative.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    part = _lock_parts([part_id])[int(part_id)]
    diff = int(new_count) - part.stock
    if diff == 0:
        raise BusinessError("The count already matches.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    return _move(part, diff, StockMovement.Kind.ADJUST, by, note=note or "Stock-take adjustment")


def low_stock_parts():
    from django.db.models import F
    return SparePart.objects.filter(stock__lte=F("min_stock")).order_by("stock", "name")


def repair_blocked_by_parts(order):
    """
    Which required parts are short for this order? [] means the repair is not blocked.
    Each entry: part, sku, required, in_stock, short. (Compares against current shelf stock only; parts promised
    to other open orders are not netted off.)
    """
    if order.status in (MaintenanceOrder.Status.COMPLETED, MaintenanceOrder.Status.CANCELLED) or order.parts_consumed_at:
        return []
    shortages = []
    for line in order.parts.select_related("part"):
        if line.part.stock < line.quantity:
            shortages.append({
                "part_id": line.part_id, "part": line.part.name, "sku": line.part.sku, "required": line.quantity,
                "in_stock": line.part.stock, "short": line.quantity - line.part.stock,
            })
    return shortages


def delay_banners():
    """'Repair delayed: waiting for part X' items for every active order short of a part."""
    out = []
    orders = MaintenanceOrder.objects.filter(status__in=MaintenanceOrder.ACTIVE).select_related("equipment").prefetch_related("parts__part")
    for order in orders:
        for s in repair_blocked_by_parts(order):
            out.append({**s, "order_id": order.id, "order_reference": order.reference, "equipment": order.equipment.code,
                        "equipment_name": order.equipment.name, "kind": order.kind,
                        "message": f"Repair delayed on {order.equipment.code}: waiting for {s['part']} ({s['sku']}) - "
                                   f"need {s['required']}, {s['in_stock']} in stock, short by {s['short']}."})
    return out


@transaction.atomic
def consume_order_parts(order, by=None):
    """Take every required part out of stock atomically (all or nothing). Idempotent per order."""
    order = MaintenanceOrder.objects.select_for_update().get(pk=order.pk)
    if order.parts_consumed_at:
        return order
    lines = list(order.parts.all())
    parts = _lock_parts([l.part_id for l in lines])
    short = [{"part": parts[l.part_id].name, "sku": parts[l.part_id].sku, "required": l.quantity,
              "in_stock": parts[l.part_id].stock, "short": l.quantity - parts[l.part_id].stock}
             for l in lines if parts[l.part_id].stock < l.quantity]
    if short:
        names = ", ".join(f"{s['part']} (short {s['short']})" for s in short)
        raise BusinessError(f"Cannot complete: missing parts - {names}.", code="parts_unavailable", details=short)
    for l in lines:
        _move(parts[l.part_id], -l.quantity, StockMovement.Kind.CONSUME, by, order, f"Used on {order.reference}")
    order.parts_consumed_at = timezone.now()
    order.save(update_fields=["parts_consumed_at"])
    return order


# ------------------------------------------------------------------ work orders
def _sync_incident(order):
    inc = BreakdownIncident.objects.filter(order=order).first()
    if not inc or inc.status == BreakdownIncident.Status.RESOLVED:
        return
    mapping = {
        MaintenanceOrder.Status.OPEN: BreakdownIncident.Status.DIAGNOSING if inc.status != BreakdownIncident.Status.REPORTED else inc.status,
        MaintenanceOrder.Status.AWAITING_PARTS: BreakdownIncident.Status.AWAITING_PARTS,
        MaintenanceOrder.Status.IN_REPAIR: BreakdownIncident.Status.REPAIRING,
        MaintenanceOrder.Status.COMPLETED: BreakdownIncident.Status.RESOLVED,
    }
    new = mapping.get(order.status)
    if new and new != inc.status:
        inc.status = new
        if new == BreakdownIncident.Status.RESOLVED:
            inc.resolved_at = timezone.now()
        inc.save(update_fields=["status", "resolved_at"])


def _set_parts(order, lines):
    """lines: [{"part": SparePart|id, "quantity": int}] replaces the order's required parts."""
    merged = {}
    for l in lines or []:
        pid = l["part"].pk if hasattr(l["part"], "pk") else int(l["part"])
        merged[pid] = merged.get(pid, 0) + int(l["quantity"])
    order.parts.all().delete()
    MaintenanceOrderPart.objects.bulk_create(MaintenanceOrderPart(order=order, part_id=p, quantity=q) for p, q in merged.items())


@transaction.atomic
def create_work_order(*, equipment, issue, kind=MaintenanceOrder.Kind.PREVENTIVE, priority="normal", assigned_mechanic="",
                      assigned_user=None, estimated_cost=0, parts=None, created_by=None):
    order = MaintenanceOrder.objects.create(
        equipment=equipment, issue=issue, kind=kind, priority=priority, assigned_mechanic=assigned_mechanic,
        assigned_user=assigned_user, estimated_cost=estimated_cost, created_by=created_by)
    _set_parts(order, parts)
    if order.parts.exists() and repair_blocked_by_parts(order):
        order.status = MaintenanceOrder.Status.AWAITING_PARTS
        order.save(update_fields=["status"])
    return order


@transaction.atomic
def update_work_order(order, *, parts=None, **fields):
    order = MaintenanceOrder.objects.select_for_update().get(pk=order.pk)
    if order.status in (MaintenanceOrder.Status.COMPLETED, MaintenanceOrder.Status.CANCELLED):
        raise BusinessError("A closed work order cannot be edited.", code="invalid_transition")
    for k, v in fields.items():
        setattr(order, k, v)
    order.save()
    if parts is not None:
        _set_parts(order, parts)
    return order


@transaction.atomic
def start_repair(order):
    """
    Begin the repair. If a required part is short the order moves to 'awaiting parts' instead (and the machine
    stays down); returns (order, shortages). Re-run once stock arrives.
    """
    order = MaintenanceOrder.objects.select_for_update().select_related("equipment").get(pk=order.pk)
    if order.status in (MaintenanceOrder.Status.COMPLETED, MaintenanceOrder.Status.CANCELLED):
        raise BusinessError(f"{order.reference} is already {order.get_status_display().lower()}.", code="invalid_transition")
    equipment = Equipment.objects.select_for_update().get(pk=order.equipment_id)
    short = repair_blocked_by_parts(order)
    if short:
        order.status = MaintenanceOrder.Status.AWAITING_PARTS
    else:
        order.status = MaintenanceOrder.Status.IN_REPAIR
        down = Equipment.Status.UNDER_REPAIR if order.kind == MaintenanceOrder.Kind.BREAKDOWN else Equipment.Status.MAINTENANCE
        if equipment.status in (Equipment.Status.AVAILABLE, Equipment.Status.BREAKDOWN, Equipment.Status.MAINTENANCE):
            equipment.status = down
            equipment.save(update_fields=["status"])
    order.save(update_fields=["status"])
    _sync_incident(order)
    return order, short


@transaction.atomic
def complete_order(order, *, by=None, actual_cost=None, resolution_notes="", resets_service=None):
    """
    Finish a work order: consume its parts atomically, record cost, and put the machine back in service.
    A preventive service (or `resets_service=True`) resets the service counters to the CURRENT engine hours.
    """
    order = MaintenanceOrder.objects.select_for_update().get(pk=order.pk)
    if order.status == MaintenanceOrder.Status.COMPLETED:
        return order  # idempotent
    if order.status == MaintenanceOrder.Status.CANCELLED:
        raise BusinessError("A cancelled work order cannot be completed.", code="invalid_transition")
    equipment = Equipment.objects.select_for_update().get(pk=order.equipment_id)
    order = consume_order_parts(order, by)
    parts_cost = sum((m.part.unit_cost * -m.quantity for m in order.stock_movements.select_related("part").filter(kind="consume")), D(0))
    order.status = MaintenanceOrder.Status.COMPLETED
    order.completed_at = timezone.now()
    order.actual_cost = D(actual_cost) if actual_cost not in (None, "") else parts_cost
    if resolution_notes:
        order.resolution_notes = resolution_notes
    order.save()

    if resets_service is None:
        resets_service = order.kind == MaintenanceOrder.Kind.PREVENTIVE
    update = []
    if resets_service and equipment.engine_hours is not None:
        equipment.last_service_hours = equipment.engine_hours
        equipment.last_service_date = timezone.localdate()
        if equipment.service_interval_hours:
            equipment.next_service_hours = equipment.engine_hours + equipment.service_interval_hours
        update += ["last_service_hours", "last_service_date", "next_service_hours"]
    other_active = MaintenanceOrder.objects.filter(
        equipment=equipment, status__in=MaintenanceOrder.ACTIVE, kind=MaintenanceOrder.Kind.BREAKDOWN).exclude(pk=order.pk).exists()
    if not other_active and equipment.status in (Equipment.Status.BREAKDOWN, Equipment.Status.UNDER_REPAIR, Equipment.Status.MAINTENANCE):
        equipment.status = Equipment.Status.AVAILABLE
        update.append("status")
    if update:
        equipment.save(update_fields=update)
    _sync_incident(order)
    return order


@transaction.atomic
def cancel_order(order):
    order = MaintenanceOrder.objects.select_for_update().get(pk=order.pk)
    if order.status in (MaintenanceOrder.Status.COMPLETED, MaintenanceOrder.Status.CANCELLED):
        raise BusinessError("This work order is already closed.", code="invalid_transition")
    if BreakdownIncident.objects.filter(order=order).exclude(status="resolved").exists():
        raise BusinessError("This order belongs to an open breakdown; resolve the breakdown instead.", code="invalid_transition")
    order.status = MaintenanceOrder.Status.CANCELLED
    order.save(update_fields=["status"])
    equipment = Equipment.objects.select_for_update().get(pk=order.equipment_id)
    if equipment.status == Equipment.Status.UNDER_REPAIR or (
            equipment.status == Equipment.Status.MAINTENANCE and order.kind != MaintenanceOrder.Kind.BREAKDOWN):
        if not MaintenanceOrder.objects.filter(equipment=equipment, status=MaintenanceOrder.Status.IN_REPAIR).exists():
            equipment.status = Equipment.Status.AVAILABLE
            equipment.save(update_fields=["status"])
    return order


# ------------------------------------------------------------------ breakdown reporting
@dataclass
class BreakdownResult:
    incident: BreakdownIncident
    affected: list  # [{"booking": Booking, "reservation": Reservation, "phase": "active" | "upcoming"}]
    created: bool = True

    def __iter__(self):  # allows: incident, affected = report_breakdown(...)
        return iter((self.incident, self.affected))


def affected_bookings(equipment, now=None):
    """Bookings that hold this machine and have not finished: ACTIVE (in progress) and UPCOMING (scheduled)."""
    from bookings.models import Booking
    from scheduling.models import Reservation

    now = now or timezone.now()
    rows = (Reservation.objects.filter(equipment=equipment, end__gt=now,
                                       booking__status__in=[Booking.Status.SCHEDULED, Booking.Status.IN_PROGRESS])
            .select_related("booking__farmer", "booking__service", "booking__field").order_by("start"))
    return [{"booking": r.booking, "reservation": r,
             "phase": "active" if r.booking.status == Booking.Status.IN_PROGRESS else "upcoming"} for r in rows]


def report_breakdown(equipment_id, reported_by, description, severity="major", lat=None, lon=None, photo=None,
                     booking_id=None, location_text=""):
    """
    A machine has broken down. In one transaction: mark it unavailable (status 'breakdown'), open the incident and a
    breakdown work order, and list the ACTIVE and UPCOMING bookings that lose it. Returns BreakdownResult
    (incident, affected) - unpackable as `incident, affected = report_breakdown(...)`.
    Reporting a machine that already has an open incident returns that incident (safe for offline retries).
    Proposals are NOT created here: see fleet.recovery.build_proposal.
    """
    if severity not in BreakdownIncident.Severity.values:
        raise BusinessError("Unknown severity.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    if not (description or "").strip():
        raise BusinessError("Describe what went wrong.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    with transaction.atomic():
        try:
            equipment = Equipment.objects.select_for_update().get(pk=equipment_id)
        except Equipment.DoesNotExist:
            raise BusinessError("Machine not found.", code="not_found", status_code=http.HTTP_404_NOT_FOUND)
        existing = BreakdownIncident.objects.filter(equipment=equipment).exclude(status="resolved").first()
        if existing:
            return BreakdownResult(existing, affected_bookings(equipment), created=False)
        booking = None
        if booking_id:
            from bookings.models import Booking
            booking = Booking.objects.filter(pk=booking_id).first()
        incident = BreakdownIncident.objects.create(
            equipment=equipment, booking=booking, reported_by=reported_by if getattr(reported_by, "pk", None) else None,
            description=description.strip(), severity=severity, latitude=lat, longitude=lon, photo=photo,
            location_text=location_text or "")
        priority = {"minor": "normal", "major": "high", "critical": "urgent"}[severity]
        order = MaintenanceOrder.objects.create(
            equipment=equipment, issue=description.strip(), kind=MaintenanceOrder.Kind.BREAKDOWN, priority=priority,
            created_by=incident.reported_by)
        incident.order = order
        incident.save(update_fields=["order"])
        equipment.status = Equipment.Status.BREAKDOWN
        equipment.save(update_fields=["status"])
        affected = affected_bookings(equipment)
    return BreakdownResult(incident, affected)


@transaction.atomic
def set_incident_status(incident, new_status, mechanic_notes=None):
    """Mechanic workflow: reported -> diagnosing -> awaiting_parts -> repairing. 'resolved' goes through resolve_incident."""
    incident = BreakdownIncident.objects.select_for_update().get(pk=incident.pk)
    if incident.status == BreakdownIncident.Status.RESOLVED:
        raise BusinessError("This breakdown is already resolved.", code="invalid_transition")
    if new_status == BreakdownIncident.Status.RESOLVED:
        raise BusinessError("Use the resolve action to close a breakdown.", code="invalid_transition")
    if new_status not in BreakdownIncident.Status.values:
        raise BusinessError("Unknown status.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    if mechanic_notes is not None:
        incident.mechanic_notes = mechanic_notes
    if new_status == BreakdownIncident.Status.REPAIRING and incident.order_id:
        _, short = start_repair(incident.order)
        incident.refresh_from_db()
        if short:
            raise BusinessError("Cannot start repair: a required part is short.", code="parts_unavailable", details=short)
        return incident
    incident.status = new_status
    incident.save(update_fields=["status", "mechanic_notes"])
    if new_status == BreakdownIncident.Status.AWAITING_PARTS and incident.order_id:
        MaintenanceOrder.objects.filter(pk=incident.order_id).update(status=MaintenanceOrder.Status.AWAITING_PARTS)
    return incident


@transaction.atomic
def resolve_incident(incident, *, by=None, resolution_notes="", actual_cost=None):
    incident = BreakdownIncident.objects.select_for_update().get(pk=incident.pk)
    if incident.status == BreakdownIncident.Status.RESOLVED:
        return incident
    if incident.order_id:
        complete_order(incident.order, by=by, actual_cost=actual_cost, resolution_notes=resolution_notes)
        incident.refresh_from_db()
    else:
        incident.status = BreakdownIncident.Status.RESOLVED
        incident.resolved_at = timezone.now()
        incident.save(update_fields=["status", "resolved_at"])
        Equipment.objects.filter(pk=incident.equipment_id, status__in=["breakdown", "under_repair"]).update(status="available")
    if resolution_notes:
        incident.mechanic_notes = (incident.mechanic_notes + "\n" if incident.mechanic_notes else "") + resolution_notes
        incident.save(update_fields=["mechanic_notes"])
    return incident


# ------------------------------------------------------------------ operator permission
def operator_can_report(user, equipment):
    """An operator may report only machines on a live job where they hold the operator slot."""
    from bookings.models import Booking
    from scheduling.models import Reservation

    profile = getattr(user, "operator_profile", None)
    if profile is None:
        return False
    mine = Reservation.objects.filter(operator=profile, booking__status__in=[Booking.Status.SCHEDULED, Booking.Status.IN_PROGRESS]
                                      ).values_list("booking_id", flat=True)
    return Reservation.objects.filter(equipment=equipment, booking_id__in=list(mine)).exists()


def machine_health(equipment):
    st = maintenance_status(equipment)
    ok, reason = is_allocatable(equipment)
    return {
        "id": equipment.id, "code": equipment.code, "name": equipment.name, "category": equipment.category,
        "category_label": equipment.get_category_display(), "status": equipment.status, "condition": equipment.condition,
        "maintenance_status": st, "maintenance_label": STATUS_LABELS[st],
        "engine_hours": equipment.engine_hours, "next_service_hours": equipment.next_service_hours,
        "last_service_hours": equipment.last_service_hours, "last_service_date": equipment.last_service_date,
        "service_interval_hours": equipment.service_interval_hours,
        "hours_to_service": equipment.hours_to_service, "hours_overdue": hours_overdue(equipment),
        "progress_pct": service_progress_pct(equipment), "mandatory_service_block": equipment.mandatory_service_block,
        "allocatable": ok, "allocatable_reason": reason, "manufacturer": equipment.manufacturer, "model": equipment.model,
        "brand_model": equipment.brand_model,
    }
