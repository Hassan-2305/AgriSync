from decimal import Decimal

from django.db.models import Q
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, serializers, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from accounts.permissions import IsManager

from . import followups
from .models import FollowUp
from .serializers import BookingSerializer


class FollowUpSerializer(serializers.ModelSerializer):
    source_reference = serializers.CharField(source="source_booking.reference", read_only=True)
    farmer = serializers.IntegerField(source="source_booking.farmer_id", read_only=True)
    farmer_name = serializers.CharField(source="source_booking.farmer.name", read_only=True)
    farmer_phone = serializers.CharField(source="source_booking.farmer.phone", read_only=True)
    village_name = serializers.CharField(source="source_booking.farmer.village.name", read_only=True)
    field_name = serializers.SerializerMethodField()
    harvested_on = serializers.DateTimeField(source="source_booking.completed_at", read_only=True)
    service_name = serializers.CharField(source="target_service.name", read_only=True)
    service_rate = serializers.DecimalField(source="target_service.unit_price", max_digits=10, decimal_places=2, read_only=True)
    created_booking_reference = serializers.CharField(source="created_booking.reference", read_only=True, default=None)
    decided_by_name = serializers.CharField(source="decided_by.username", read_only=True, default=None)

    class Meta:
        model = FollowUp
        fields = ["id", "source_booking", "source_reference", "farmer", "farmer_name", "farmer_phone", "village_name", "field_name",
                  "harvested_on", "target_service", "service_name", "service_rate", "recommended_quantity", "recommended_date",
                  "status", "created_booking", "created_booking_reference", "created_at", "decided_by_name", "decided_at", "note"]
        read_only_fields = fields

    def get_field_name(self, obj) -> str:
        return obj.source_booking.field.name if obj.source_booking.field_id else ""


class ConfirmSerializer(serializers.Serializer):
    date = serializers.DateField(required=False)
    quantity = serializers.DecimalField(max_digits=8, decimal_places=2, required=False, min_value=Decimal("0.01"))


class DismissSerializer(serializers.Serializer):
    note = serializers.CharField(max_length=250, required=False, allow_blank=True, default="")


class FollowUpViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """Harvest -> straw-reaper recommendations. Managers only."""

    permission_classes = [IsManager]
    serializer_class = FollowUpSerializer
    queryset = FollowUp.objects.select_related(
        "source_booking__farmer__village", "source_booking__field", "target_service", "created_booking", "decided_by")
    filterset_fields = ["status"]

    def get_queryset(self):
        qs = super().get_queryset()
        term = (self.request.query_params.get("search") or "").strip()
        if term:
            qs = qs.filter(Q(source_booking__reference__icontains=term) | Q(source_booking__farmer__name__icontains=term)
                           | Q(source_booking__farmer__village__name__icontains=term))
        return qs

    @extend_schema(responses={200: dict})
    @action(detail=False, methods=["get"])
    def summary(self, request):
        return Response(followups.coverage_summary())

    @extend_schema(request=ConfirmSerializer, responses={200: dict})
    @action(detail=True, methods=["post"])
    def confirm(self, request, pk=None):
        followup = self.get_object()
        data = ConfirmSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        already = followup.status == FollowUp.Status.CONFIRMED
        booking = followups.confirm_followup(followup, request.user, **data.validated_data)
        from .models import Booking
        fresh = Booking.objects.select_related("farmer__village", "service", "invoice").prefetch_related(
            "reservations__equipment", "reservations__operator").get(pk=booking.pk)
        return Response({
            "already_confirmed": already, "booking": BookingSerializer(fresh).data,
            "availability": followups.availability_hint(fresh) if fresh.status == "pending" else "",
            "followup": FollowUpSerializer(self.get_queryset().get(pk=followup.pk)).data,
        })

    @extend_schema(request=DismissSerializer, responses={200: FollowUpSerializer})
    @action(detail=True, methods=["post"])
    def dismiss(self, request, pk=None):
        followup = self.get_object()
        data = DismissSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        followups.dismiss_followup(followup, request.user, data.validated_data["note"])
        return Response(FollowUpSerializer(self.get_queryset().get(pk=followup.pk)).data)
