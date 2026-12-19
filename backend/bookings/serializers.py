from decimal import Decimal

from rest_framework import serializers

from farmers.models import Farmer

from .models import Booking, Service
from .services import describe_requirements


class ServiceSerializer(serializers.ModelSerializer):
    billing_unit_label = serializers.CharField(source="get_billing_unit_display", read_only=True)
    requirements = serializers.SerializerMethodField()

    class Meta:
        model = Service
        fields = [
            "id", "code", "name", "description", "billing_unit", "billing_unit_label", "unit_price",
            "required_categories", "operator_skill", "acres_per_hour", "is_active", "requirements",
        ]
        read_only_fields = ["code", "billing_unit", "required_categories", "operator_skill"]  # structure is fixed in Phase 1

    def get_requirements(self, service) -> list:
        return describe_requirements(service)

    def validate_unit_price(self, value):
        if value <= 0:
            raise serializers.ValidationError("Price must be greater than zero.")
        return value


class BookingSerializer(serializers.ModelSerializer):
    """Read shape used everywhere (list, detail, action responses)."""

    farmer_name = serializers.CharField(source="farmer.name", read_only=True)
    farmer_phone = serializers.CharField(source="farmer.phone", read_only=True)
    village_name = serializers.CharField(source="farmer.village.name", read_only=True)
    service_name = serializers.CharField(source="service.name", read_only=True)
    billing_unit = serializers.CharField(source="service.billing_unit", read_only=True)
    allocations = serializers.SerializerMethodField()
    invoice = serializers.SerializerMethodField()

    class Meta:
        model = Booking
        fields = [
            "id", "reference", "farmer", "farmer_name", "farmer_phone", "village_name", "service", "service_name",
            "billing_unit", "requested_date", "preferred_time", "needed_by", "quantity", "estimated_duration_hours",
            "agreed_rate", "estimated_amount", "notes", "status", "created_at", "scheduled_start", "scheduled_end",
            "started_at", "completed_at", "actual_quantity", "actual_start", "actual_end", "meter_start", "meter_end",
            "completion_notes", "allocations", "invoice",
        ]

    def get_allocations(self, booking) -> list:
        return [
            {
                "type": "equipment" if r.equipment_id else "operator",
                "id": r.equipment_id or r.operator_id,
                "label": f"{r.equipment.code} {r.equipment.name}" if r.equipment_id else r.operator.name,
                "start": r.start, "end": r.end,
            }
            for r in booking.reservations.all()
        ]

    def get_invoice(self, booking):
        invoice = getattr(booking, "invoice", None)
        if not invoice:
            return None
        return {"id": invoice.id, "reference": invoice.reference, "total_amount": invoice.total_amount,
                "amount_paid": invoice.amount_paid, "status": invoice.status}


class BookingWriteSerializer(serializers.Serializer):
    """Input for create / edit. Pricing is calculated by bookings.services, never trusted from the client."""

    farmer = serializers.PrimaryKeyRelatedField(queryset=Farmer.objects.all())
    service = serializers.PrimaryKeyRelatedField(queryset=Service.objects.all())
    requested_date = serializers.DateField()
    preferred_time = serializers.TimeField(required=False, allow_null=True)
    needed_by = serializers.DateField(required=False, allow_null=True)
    quantity = serializers.DecimalField(max_digits=8, decimal_places=2, min_value=Decimal("0.01"))
    notes = serializers.CharField(required=False, allow_blank=True, default="")


class StartSerializer(serializers.Serializer):
    meter_start = serializers.DecimalField(max_digits=8, decimal_places=1, required=False, allow_null=True, min_value=0)


class CompleteSerializer(serializers.Serializer):
    actual_quantity = serializers.DecimalField(max_digits=8, decimal_places=2, min_value=Decimal("0.01"))
    actual_start = serializers.DateTimeField(required=False, allow_null=True)
    actual_end = serializers.DateTimeField(required=False, allow_null=True)
    meter_start = serializers.DecimalField(max_digits=8, decimal_places=1, required=False, allow_null=True, min_value=0)
    meter_end = serializers.DecimalField(max_digits=8, decimal_places=1, required=False, allow_null=True, min_value=0)
    completion_notes = serializers.CharField(required=False, allow_blank=True, default="")


class ScheduleSerializer(serializers.Serializer):
    start = serializers.DateTimeField(required=False, help_text="Optional manual start. Omit to let the scheduler pick the earliest slot.")
