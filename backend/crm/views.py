from django.db.models import Count
from django_filters import rest_framework as filters
from drf_spectacular.utils import extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsManager
from bookings.models import Booking
from bookings.serializers import BookingSerializer
from config.exceptions import BusinessError
from farmers.models import Farmer, LandUnit, Village

from . import services
from .models import BookingRequest, DistrictLandUnit, FarmField, FarmerGroup, FieldCropRecord, GroupMembership, GroupRate
from .serializers import (
    BookingRequestSerializer, ConvertSerializer, CropRecordSerializer, DistrictLandUnitSerializer, FarmFieldSerializer,
    FarmerGroupSerializer, GroupBookSerializer, GroupRateSerializer, NoteSerializer, StatusSerializer,
)


class FieldFilter(filters.FilterSet):
    crop = filters.CharFilter(lookup_expr="icontains")

    class Meta:
        model = FarmField
        fields = ["farmer", "village", "is_active"]


def operator_field_scope(user, queryset):
    """Operators only see fields of jobs assigned to them (enforced here, not just in the UI)."""
    if user.role == "operator":
        profile = getattr(user, "operator_profile", None)
        if not profile:
            return queryset.none()
        return queryset.filter(bookings__reservations__operator=profile).distinct()
    return queryset


class FarmFieldViewSet(viewsets.ModelViewSet):
    """A farmer's saved fields. Area is stored in the farmer's own unit plus a conversion snapshot."""

    queryset = FarmField.objects.select_related("farmer", "village", "original_unit").prefetch_related("crop_history")
    serializer_class = FarmFieldSerializer
    filterset_class = FieldFilter
    search_fields = ["name", "crop", "farmer__name", "farmer__phone", "village__name"]
    ordering_fields = ["name", "declared_acres", "created_at"]

    def get_queryset(self):
        return operator_field_scope(self.request.user, super().get_queryset())

    def destroy(self, request, *args, **kwargs):  # soft: bookings keep pointing at the field
        field = self.get_object()
        field.is_active = False
        field.save(update_fields=["is_active"])
        return Response(self.get_serializer(field).data)

    @extend_schema(responses={200: dict})
    @action(detail=False, methods=["get"])
    def convert(self, request):
        """Preview ?area=12&unit=<id>&village=<id> -> acres and which factor applies (used by the field form)."""
        from decimal import Decimal, InvalidOperation
        try:
            area = Decimal(request.query_params.get("area", ""))
            unit = LandUnit.objects.get(pk=request.query_params.get("unit"))
        except (InvalidOperation, LandUnit.DoesNotExist, ValueError):
            raise BusinessError("Provide a numeric area and a valid unit.", code="validation_error", status_code=400)
        village = Village.objects.filter(pk=request.query_params.get("village") or None).first()
        factor, source = services.resolve_acres_per_unit(unit, village)
        return Response({"area": area, "unit": unit.code, "factor": factor, "source": source, "acres": services.to_acres(area, factor)})


class CropRecordViewSet(viewsets.ModelViewSet):
    queryset = FieldCropRecord.objects.select_related("field")
    serializer_class = CropRecordSerializer
    filterset_fields = ["field", "season", "year"]
    pagination_class = None

    def get_queryset(self):
        qs = super().get_queryset()
        if self.request.user.role == "operator":
            ids = operator_field_scope(self.request.user, FarmField.objects.all()).values("id")
            qs = qs.filter(field_id__in=ids)
        return qs


class DistrictLandUnitViewSet(viewsets.ModelViewSet):
    queryset = DistrictLandUnit.objects.select_related("unit")
    serializer_class = DistrictLandUnitSerializer
    permission_classes = [IsManager]
    pagination_class = None


class RequestFilter(filters.FilterSet):
    created_after = filters.DateFilter(field_name="created_at", lookup_expr="date__gte")
    created_before = filters.DateFilter(field_name="created_at", lookup_expr="date__lte")
    open = filters.BooleanFilter(method="filter_open", help_text="true = still needs action (new, follow up, contacted)")

    def filter_open(self, queryset, name, value):
        states = [BookingRequest.Status.NEW, BookingRequest.Status.FOLLOW_UP, BookingRequest.Status.CONTACTED]
        return queryset.filter(status__in=states) if value else queryset.exclude(status__in=states)

    class Meta:
        model = BookingRequest
        fields = ["status", "source", "farmer", "village", "service", "group"]


class BookingRequestViewSet(viewsets.ModelViewSet):
    """The request inbox. Manager-only: requests carry caller phone numbers and money-related intent."""

    queryset = BookingRequest.objects.select_related(
        "farmer", "village", "service", "group", "field", "converted_booking", "created_by").prefetch_related("events__actor")
    serializer_class = BookingRequestSerializer
    permission_classes = [IsManager]
    filterset_class = RequestFilter
    search_fields = ["caller_name", "phone", "village__name", "farmer__name", "crop", "notes"]
    ordering_fields = ["created_at", "required_date", "status"]
    http_method_names = ["get", "post", "patch", "head", "options"]

    @extend_schema(responses={200: dict})
    @action(detail=False, methods=["get"])
    def counts(self, request):
        """Per-status counts so the inbox can show 'nothing lost' tallies, plus open missed calls."""
        by_status = {s: 0 for s, _ in BookingRequest.Status.choices}
        for row in BookingRequest.objects.values("status").annotate(c=Count("id")):
            by_status[row["status"]] = row["c"]
        open_states = [BookingRequest.Status.NEW, BookingRequest.Status.FOLLOW_UP]
        return Response({
            "by_status": by_status, "total": sum(by_status.values()),
            "open": by_status["new"] + by_status["follow_up"],
            "open_missed_calls": BookingRequest.objects.filter(source="missed_call", status__in=open_states).count(),
        })

    @extend_schema(request=StatusSerializer, responses={200: BookingRequestSerializer})
    @action(detail=True, methods=["post"], url_path="set-status")
    def set_status(self, request, pk=None):
        data = StatusSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        req = services.change_status(self.get_object(), data.validated_data["status"], actor=request.user, note=data.validated_data["note"])
        return Response(self.get_serializer(self.get_queryset().get(pk=req.pk)).data)

    @extend_schema(request=NoteSerializer, responses={200: BookingRequestSerializer})
    @action(detail=True, methods=["post"])
    def note(self, request, pk=None):
        data = NoteSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        req = self.get_object()
        services.log_event(req, "note", actor=request.user, message=data.validated_data["note"])
        return Response(self.get_serializer(self.get_queryset().get(pk=req.pk)).data)

    @extend_schema(request=ConvertSerializer, responses={201: dict})
    @action(detail=True, methods=["post"])
    def convert(self, request, pk=None):
        data = ConvertSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        req, bookings = services.convert_request(self.get_object(), actor=request.user, **data.validated_data)
        return Response({
            "request": self.get_serializer(self.get_queryset().get(pk=req.pk)).data,
            "bookings": BookingSerializer(Booking.objects.filter(pk__in=[b.pk for b in bookings]).select_related(
                "farmer__village", "service"), many=True).data,
        }, status=status.HTTP_201_CREATED)


class FarmerGroupViewSet(viewsets.ModelViewSet):
    queryset = FarmerGroup.objects.select_related("village", "representative").prefetch_related(
        "memberships__farmer__village", "rates__service").annotate(member_count=Count("memberships", distinct=True))
    serializer_class = FarmerGroupSerializer
    permission_classes = [IsManager]
    filterset_fields = ["village", "is_active"]
    search_fields = ["name", "village__name"]

    def _fresh(self, group):
        return self.get_serializer(self.get_queryset().get(pk=group.pk)).data

    @action(detail=True, methods=["post"], url_path="add-member")
    def add_member(self, request, pk=None):
        group = self.get_object()
        farmer = Farmer.objects.filter(pk=request.data.get("farmer")).first()
        if not farmer:
            raise BusinessError("Choose a farmer.", code="validation_error", status_code=400)
        GroupMembership.objects.get_or_create(group=group, farmer=farmer)
        return Response(self._fresh(group))

    @action(detail=True, methods=["post"], url_path="remove-member")
    def remove_member(self, request, pk=None):
        group = self.get_object()
        GroupMembership.objects.filter(group=group, farmer_id=request.data.get("farmer")).delete()
        if group.representative_id and not group.memberships.filter(farmer_id=group.representative_id).exists():
            group.representative = None
            group.save(update_fields=["representative"])
        return Response(self._fresh(group))

    @extend_schema(request=GroupRateSerializer, responses={201: FarmerGroupSerializer})
    @action(detail=True, methods=["post"], url_path="set-rate")
    def set_rate(self, request, pk=None):
        group = self.get_object()
        data = GroupRateSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        GroupRate.objects.create(group=group, **data.validated_data)
        return Response(self._fresh(group), status=status.HTTP_201_CREATED)

    @extend_schema(request=GroupBookSerializer, responses={201: dict})
    @action(detail=True, methods=["post"])
    def book(self, request, pk=None):
        """A village representative books for N members at once, using the group's agreed rate when one is valid."""
        group = self.get_object()
        data = GroupBookSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        v = data.validated_data
        bookings, rate = services.create_group_booking(
            group=group, service=v["service"], requested_date=v["requested_date"], needed_by=v.get("needed_by"),
            notes=v["notes"], items=[dict(i) for i in v["items"]])
        return Response({
            "group_rate_applied": GroupRateSerializer(rate).data if rate else None,
            "bookings": BookingSerializer(Booking.objects.filter(pk__in=[b.pk for b in bookings]).select_related(
                "farmer__village", "service"), many=True).data,
        }, status=status.HTTP_201_CREATED)


class FarmerProfileView(APIView):
    permission_classes = [IsManager]

    @extend_schema(responses={200: dict})
    def get(self, request, pk):
        farmer = Farmer.objects.select_related("village", "land_unit").filter(pk=pk).first()
        if not farmer:
            raise BusinessError("Farmer not found.", code="not_found", status_code=404)
        return Response(services.farmer_profile(farmer))


class ConfirmationMessageView(APIView):
    permission_classes = [IsManager]

    @extend_schema(responses={200: dict})
    def get(self, request, booking_id):
        booking = Booking.objects.select_related("farmer", "service").filter(pk=booking_id).first()
        if not booking:
            raise BusinessError("Booking not found.", code="not_found", status_code=404)
        return Response(services.render_confirmation(booking, request.query_params.get("lang", "en")))
