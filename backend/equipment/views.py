from django.db.models import Prefetch
from rest_framework import viewsets

from scheduling.models import Reservation

from .models import Equipment, Operator
from .serializers import EquipmentSerializer, OperatorSerializer

_with_booking = Reservation.objects.select_related("booking__farmer", "booking__service")


class EquipmentViewSet(viewsets.ModelViewSet):
    """Fleet CRUD. Change maintenance with PATCH {"status": "maintenance"}."""

    queryset = Equipment.objects.prefetch_related(Prefetch("reservations", queryset=_with_booking))
    serializer_class = EquipmentSerializer
    filterset_fields = ["category", "status"]  # ?category=tractor&status=available
    search_fields = ["code", "name", "brand_model"]
    ordering_fields = ["code", "name", "category", "engine_hours"]
    pagination_class = None  # fleet is small; the UI wants the whole list


class OperatorViewSet(viewsets.ModelViewSet):
    queryset = Operator.objects.prefetch_related(Prefetch("reservations", queryset=_with_booking))
    serializer_class = OperatorSerializer
    filterset_fields = ["is_active"]
    search_fields = ["name", "phone"]
    pagination_class = None
