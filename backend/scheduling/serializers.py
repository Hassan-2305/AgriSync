from rest_framework import serializers

from .models import OperatorLeave, Reservation, SchedulePlan, SchedulingConfig


class ReservationSerializer(serializers.ModelSerializer):
    booking_reference = serializers.CharField(source="booking.reference", read_only=True)
    booking_status = serializers.CharField(source="booking.status", read_only=True)
    farmer_name = serializers.CharField(source="booking.farmer.name", read_only=True)
    village_name = serializers.CharField(source="booking.farmer.village.name", read_only=True)
    service_name = serializers.CharField(source="booking.service.name", read_only=True)
    resource_type = serializers.SerializerMethodField()
    resource_label = serializers.SerializerMethodField()
    # Lets the timeline flag a reservation sitting on a machine that has since gone into maintenance.
    equipment_status = serializers.CharField(source="equipment.status", read_only=True, default=None)
    booking_urgency = serializers.IntegerField(source="booking.urgency", read_only=True)

    class Meta:
        model = Reservation
        fields = [
            "id", "booking", "booking_reference", "booking_status", "farmer_name", "village_name", "service_name",
            "equipment", "operator", "resource_type", "resource_label", "equipment_status", "booking_urgency", "start", "end",
        ]

    def get_resource_type(self, reservation) -> str:
        return "equipment" if reservation.equipment_id else "operator"

    def get_resource_label(self, reservation) -> str:
        return reservation.equipment.code if reservation.equipment_id else reservation.operator.name


class OperatorLeaveSerializer(serializers.ModelSerializer):
    operator_name = serializers.CharField(source="operator.name", read_only=True)

    class Meta:
        model = OperatorLeave
        fields = ["id", "operator", "operator_name", "start_date", "end_date", "reason", "created_at"]
        read_only_fields = ["created_at"]

    def validate(self, attrs):
        start = attrs.get("start_date", getattr(self.instance, "start_date", None))
        end = attrs.get("end_date", getattr(self.instance, "end_date", None))
        if start and end and end < start:
            raise serializers.ValidationError({"end_date": "End date cannot be before the start date."})
        return attrs


class SchedulingConfigSerializer(serializers.ModelSerializer):
    class Meta:
        model = SchedulingConfig
        fields = ["travel_buffer_enabled", "urgency_enabled", "aging_hours", "weight_load", "weight_travel", "weight_idle", "weight_group", "updated_at"]
        read_only_fields = ["updated_at"]

    def validate(self, attrs):
        for name in ("weight_load", "weight_travel", "weight_idle", "weight_group"):
            if name in attrs and not 0 <= attrs[name] <= 100:
                raise serializers.ValidationError({name: "Use a value between 0 and 100."})
        return attrs


class SchedulePlanSerializer(serializers.ModelSerializer):
    class Meta:
        model = SchedulePlan
        fields = ["id", "status", "created_at", "applied_at", "summary", "items", "result", "config_snapshot"]


class PreviewRequestSerializer(serializers.Serializer):
    booking_ids = serializers.ListField(child=serializers.IntegerField(), required=False, allow_empty=True)


class ApplyRequestSerializer(serializers.Serializer):
    plan_id = serializers.IntegerField()
    booking_ids = serializers.ListField(child=serializers.IntegerField(), required=False, allow_empty=True)


class MoveRequestSerializer(serializers.Serializer):
    booking = serializers.IntegerField()
    start = serializers.DateTimeField(required=False, help_text="New start for the whole booking. Omit to keep the time.")
    equipment_ids = serializers.ListField(child=serializers.IntegerField(), required=False, help_text="Complete replacement machine list. Omit to keep.")
    operator_id = serializers.IntegerField(required=False, allow_null=True)
