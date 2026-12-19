from rest_framework import serializers

from . import recovery, services
from .models import (
    BreakdownIncident, MaintenanceOrder, MaintenanceOrderPart, RecoveryItem, RecoveryProposal, SparePart, StockMovement,
)


class SparePartSerializer(serializers.ModelSerializer):
    is_low = serializers.BooleanField(read_only=True)
    stock = serializers.IntegerField(read_only=True)  # changed only through stock actions (movements are audited)
    initial_stock = serializers.IntegerField(write_only=True, required=False, min_value=0)
    compatible_codes = serializers.SerializerMethodField()

    class Meta:
        model = SparePart
        fields = ["id", "name", "sku", "compatible_equipment", "compatible_codes", "stock", "initial_stock", "min_stock",
                  "unit_cost", "supplier", "is_low"]

    def get_compatible_codes(self, part) -> list:
        return [e.code for e in part.compatible_equipment.all()]

    def create(self, validated):
        initial = validated.pop("initial_stock", 0)
        compat = validated.pop("compatible_equipment", [])
        part = SparePart.objects.create(**validated)
        part.compatible_equipment.set(compat)
        if initial:
            services.add_stock(part.id, initial, by=self.context["request"].user, note="Opening stock")
            part.refresh_from_db()
        return part


class StockMovementSerializer(serializers.ModelSerializer):
    part_name = serializers.CharField(source="part.name", read_only=True)
    part_sku = serializers.CharField(source="part.sku", read_only=True)
    by_name = serializers.SerializerMethodField()
    order_reference = serializers.SerializerMethodField()

    class Meta:
        model = StockMovement
        fields = ["id", "part", "part_name", "part_sku", "quantity", "kind", "work_order", "order_reference", "note", "by_name", "timestamp"]

    def get_by_name(self, m) -> str:
        return (m.by.get_full_name() or m.by.username) if m.by else ""

    def get_order_reference(self, m):
        return m.work_order.reference if m.work_order_id else None


class OrderPartSerializer(serializers.ModelSerializer):
    part_name = serializers.CharField(source="part.name", read_only=True)
    sku = serializers.CharField(source="part.sku", read_only=True)
    in_stock = serializers.IntegerField(source="part.stock", read_only=True)

    class Meta:
        model = MaintenanceOrderPart
        fields = ["part", "part_name", "sku", "quantity", "in_stock"]


class MaintenanceOrderSerializer(serializers.ModelSerializer):
    reference = serializers.CharField(read_only=True)
    equipment_code = serializers.CharField(source="equipment.code", read_only=True)
    equipment_name = serializers.CharField(source="equipment.name", read_only=True)
    parts = OrderPartSerializer(many=True, required=False)
    shortages = serializers.SerializerMethodField()
    incident = serializers.PrimaryKeyRelatedField(read_only=True)

    class Meta:
        model = MaintenanceOrder
        fields = ["id", "reference", "equipment", "equipment_code", "equipment_name", "issue", "kind", "assigned_mechanic",
                  "assigned_user", "priority", "estimated_cost", "actual_cost", "status", "opened_at", "completed_at",
                  "resolution_notes", "parts", "shortages", "incident"]
        read_only_fields = ["status", "actual_cost", "opened_at", "completed_at", "resolution_notes"]

    def get_shortages(self, order) -> list:
        return services.repair_blocked_by_parts(order)

    def create(self, validated):
        parts = validated.pop("parts", [])
        return services.create_work_order(parts=parts, created_by=self.context["request"].user, **validated)

    def update(self, instance, validated):
        parts = validated.pop("parts", None)
        validated.pop("equipment", None)
        return services.update_work_order(instance, parts=parts, **validated)


class ReportBreakdownSerializer(serializers.Serializer):
    equipment = serializers.IntegerField()
    description = serializers.CharField()
    severity = serializers.ChoiceField(choices=BreakdownIncident.Severity.choices, default="major")
    latitude = serializers.DecimalField(max_digits=9, decimal_places=6, required=False, allow_null=True)
    longitude = serializers.DecimalField(max_digits=9, decimal_places=6, required=False, allow_null=True)
    location_text = serializers.CharField(required=False, allow_blank=True, max_length=200)
    photo = serializers.ImageField(required=False, allow_null=True)
    booking = serializers.IntegerField(required=False, allow_null=True)


def _booking_brief(b, reservation=None, phase=None):
    return {
        "id": b.id, "reference": b.reference, "farmer": b.farmer.name, "farmer_phone": b.farmer.phone,
        "service": b.service.name, "status": b.status, "phase": phase, "quantity": b.quantity,
        "start": reservation.start if reservation else b.scheduled_start, "end": reservation.end if reservation else b.scheduled_end,
        "needed_by": b.needed_by, "urgency": b.urgency,
    }


class BreakdownIncidentSerializer(serializers.ModelSerializer):
    reference = serializers.CharField(read_only=True)
    equipment_code = serializers.CharField(source="equipment.code", read_only=True)
    equipment_name = serializers.CharField(source="equipment.name", read_only=True)
    reported_by_name = serializers.SerializerMethodField()
    order_summary = serializers.SerializerMethodField()
    affected_bookings = serializers.SerializerMethodField()
    latest_proposal = serializers.SerializerMethodField()

    class Meta:
        model = BreakdownIncident
        fields = ["id", "reference", "equipment", "equipment_code", "equipment_name", "booking", "reported_by_name", "reported_at",
                  "latitude", "longitude", "location_text", "description", "severity", "photo", "status", "mechanic_notes",
                  "resolved_at", "order", "order_summary", "affected_bookings", "latest_proposal"]
        read_only_fields = fields

    def get_reported_by_name(self, i) -> str:
        return (i.reported_by.get_full_name() or i.reported_by.username) if i.reported_by else ""

    def get_order_summary(self, i):
        if not i.order_id:
            return None
        return {"id": i.order_id, "reference": i.order.reference, "status": i.order.status, "shortages": services.repair_blocked_by_parts(i.order)}

    def get_affected_bookings(self, i) -> list:
        request = self.context.get("request")
        if request is not None and not request.user.is_manager:
            return []
        if not i.is_open:
            return []
        return [_booking_brief(a["booking"], a["reservation"], a["phase"]) for a in services.affected_bookings(i.equipment)]

    def get_latest_proposal(self, i):
        request = self.context.get("request")
        if request is not None and not request.user.is_manager:
            return None
        p = i.proposals.exclude(status="superseded").first()
        return {"id": p.id, "status": p.status, "summary": p.summary, "created_at": p.created_at} if p else None


class RecoveryItemSerializer(serializers.ModelSerializer):
    booking_reference = serializers.CharField(source="booking.reference", read_only=True)
    farmer = serializers.CharField(source="booking.farmer.name", read_only=True)
    service = serializers.CharField(source="booking.service.name", read_only=True)
    quantity = serializers.DecimalField(source="booking.quantity", max_digits=8, decimal_places=2, read_only=True)
    needed_by = serializers.DateField(source="booking.needed_by", read_only=True)

    class Meta:
        model = RecoveryItem
        fields = ["id", "booking", "booking_reference", "farmer", "service", "quantity", "needed_by", "phase", "outcome", "strategy",
                  "original", "replacement", "delay_minutes", "done_quantity", "remaining_quantity", "done_source", "reasons",
                  "draft_message", "apply_status", "apply_message", "continuation_booking"]


class RecoveryProposalSerializer(serializers.ModelSerializer):
    items = RecoveryItemSerializer(many=True, read_only=True)
    waiting_farmers = serializers.SerializerMethodField()
    incident_reference = serializers.CharField(source="incident.reference", read_only=True)
    equipment_code = serializers.CharField(source="incident.equipment.code", read_only=True)

    class Meta:
        model = RecoveryProposal
        fields = ["id", "incident", "incident_reference", "equipment_code", "status", "created_at", "approved_at", "summary",
                  "overrides", "apply_report", "items", "waiting_farmers"]

    def get_waiting_farmers(self, p) -> list:
        return recovery.waiting_farmers(p)
