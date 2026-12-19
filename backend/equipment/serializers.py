from django.utils import timezone
from rest_framework import serializers

from .models import Category, Equipment, Operator


def _reservation_summary(reservation):
    booking = reservation.booking
    return {
        "id": reservation.id,
        "booking": booking.id,
        "booking_reference": booking.reference,
        "farmer_name": booking.farmer.name,
        "service_name": booking.service.name,
        "start": reservation.start,
        "end": reservation.end,
        "status": booking.status,
    }


class EquipmentSerializer(serializers.ModelSerializer):
    category_label = serializers.CharField(source="get_category_display", read_only=True)
    status_label = serializers.CharField(source="get_status_display", read_only=True)
    hours_to_service = serializers.DecimalField(max_digits=8, decimal_places=1, read_only=True)
    in_use_now = serializers.SerializerMethodField()
    next_reservation_start = serializers.SerializerMethodField()
    upcoming_reservations = serializers.SerializerMethodField()

    class Meta:
        model = Equipment
        fields = [
            "id", "code", "name", "category", "category_label", "brand_model", "status", "status_label",
            "engine_hours", "next_service_hours", "hours_to_service", "notes", "compatible_tractors",
            "in_use_now", "next_reservation_start", "upcoming_reservations", "created_at",
        ]
        read_only_fields = ["created_at"]

    def _active_reservations(self, equipment):
        # Cheap enough for this scale; the list view prefetches 'reservations'.
        now = timezone.now()
        reservations = [r for r in equipment.reservations.all() if r.end > now]
        return sorted(reservations, key=lambda r: r.start)

    def get_in_use_now(self, equipment) -> bool:
        now = timezone.now()
        return any(r.start <= now < r.end for r in self._active_reservations(equipment))

    def get_next_reservation_start(self, equipment):
        upcoming = self._active_reservations(equipment)
        return upcoming[0].start if upcoming else None

    def get_upcoming_reservations(self, equipment) -> list:
        return [_reservation_summary(r) for r in self._active_reservations(equipment)[:10]]

    def validate(self, attrs):
        engine = attrs.get("engine_hours", getattr(self.instance, "engine_hours", None))
        service = attrs.get("next_service_hours", getattr(self.instance, "next_service_hours", None))
        if engine is not None and engine < 0:
            raise serializers.ValidationError({"engine_hours": "Engine hours cannot be negative."})
        if engine is not None and service is not None and service < engine:
            # Allowed (service overdue) but worth flagging only in the UI; do not block data entry.
            pass
        compatible = attrs.get("compatible_tractors")
        if compatible and attrs.get("category", getattr(self.instance, "category", None)) == Category.TRACTOR:
            raise serializers.ValidationError({"compatible_tractors": "Only attachments have compatible tractors."})
        return attrs


class OperatorSerializer(serializers.ModelSerializer):
    upcoming_reservations = serializers.SerializerMethodField()
    skills = serializers.ListField(child=serializers.ChoiceField(choices=Category.choices), required=False)

    class Meta:
        model = Operator
        fields = [
            "id", "name", "phone", "skills", "is_active", "shift_start", "shift_end", "wage_rate", "notes",
            "user", "upcoming_reservations",
        ]

    def get_upcoming_reservations(self, operator) -> list:
        now = timezone.now()
        reservations = sorted((r for r in operator.reservations.all() if r.end > now), key=lambda r: r.start)
        return [_reservation_summary(r) for r in reservations[:10]]

    def validate(self, attrs):
        start = attrs.get("shift_start", getattr(self.instance, "shift_start", None))
        end = attrs.get("shift_end", getattr(self.instance, "shift_end", None))
        if start and end and str(start) >= str(end):
            raise serializers.ValidationError({"shift_end": "Shift end must be after shift start."})
        return attrs
