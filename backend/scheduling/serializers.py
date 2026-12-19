from rest_framework import serializers

from .models import Reservation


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

    class Meta:
        model = Reservation
        fields = [
            "id", "booking", "booking_reference", "booking_status", "farmer_name", "village_name", "service_name",
            "equipment", "operator", "resource_type", "resource_label", "equipment_status", "start", "end",
        ]

    def get_resource_type(self, reservation) -> str:
        return "equipment" if reservation.equipment_id else "operator"

    def get_resource_label(self, reservation) -> str:
        return reservation.equipment.code if reservation.equipment_id else reservation.operator.name
