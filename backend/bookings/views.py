from django_filters import rest_framework as filters
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.exceptions import PermissionDenied

from config.exceptions import BusinessError
from scheduling import scheduler

from . import services
from .models import Booking, Service
from .serializers import (
    BookingSerializer, BookingWriteSerializer, CompleteSerializer, ScheduleSerializer, ServiceSerializer, StartSerializer,
)


class ServiceViewSet(viewsets.ModelViewSet):
    """The price list. Managers can PATCH unit_price (Settings page); changing it never alters old bookings."""

    queryset = Service.objects.all()
    serializer_class = ServiceSerializer
    http_method_names = ["get", "patch", "head", "options"]
    pagination_class = None


class BookingFilter(filters.FilterSet):
    requested_after = filters.DateFilter(field_name="requested_date", lookup_expr="gte")
    requested_before = filters.DateFilter(field_name="requested_date", lookup_expr="lte")
    scheduled_on = filters.DateFilter(field_name="scheduled_start", lookup_expr="date")

    class Meta:
        model = Booking
        fields = ["status", "farmer", "service"]


class BookingViewSet(viewsets.ModelViewSet):
    """
    Bookings. Status is never edited directly: use the action endpoints
    (schedule / start / complete / cancel) which enforce the allowed transitions.
    """

    queryset = Booking.objects.select_related("farmer__village", "service", "invoice").prefetch_related(
        "reservations__equipment", "reservations__operator"
    )
    serializer_class = BookingSerializer
    filterset_class = BookingFilter
    search_fields = ["reference", "farmer__name", "farmer__phone", "farmer__village__name"]
    ordering_fields = ["created_at", "requested_date", "estimated_amount", "scheduled_start"]
    http_method_names = ["get", "post", "patch", "head", "options"]  # no DELETE: cancel instead
    operator_actions = ("start", "complete")  # operators may only run these write actions

    def _fresh(self, booking):
        return BookingSerializer(self.get_queryset().get(pk=booking.pk)).data

    def _check_operator_owns(self, request, booking):
        """An operator can only start/complete jobs that they are assigned to."""
        if request.user.role == "operator":
            profile = getattr(request.user, "operator_profile", None)
            if not profile or not booking.reservations.filter(operator=profile).exists():
                raise PermissionDenied("You can only update jobs assigned to you.")

    @extend_schema(request=BookingWriteSerializer, responses={201: BookingSerializer})
    def create(self, request, *args, **kwargs):
        data = BookingWriteSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        booking = services.create_booking(**data.validated_data)
        return Response(self._fresh(booking), status=status.HTTP_201_CREATED)

    @extend_schema(request=BookingWriteSerializer, responses={200: BookingSerializer})
    def partial_update(self, request, *args, **kwargs):
        booking = self.get_object()
        merged = {
            "farmer": booking.farmer_id, "service": booking.service_id, "requested_date": booking.requested_date,
            "preferred_time": booking.preferred_time, "needed_by": booking.needed_by, "quantity": booking.quantity,
            "notes": booking.notes, **request.data,
        }
        data = BookingWriteSerializer(data=merged)
        data.is_valid(raise_exception=True)
        booking = services.update_pending_booking(booking, **{"preferred_time": None, "needed_by": None, **data.validated_data})
        return Response(self._fresh(booking))

    @extend_schema(parameters=[OpenApiParameter("service", int), OpenApiParameter("quantity", float)], responses={200: dict})
    @action(detail=False, methods=["get"])
    def estimate(self, request):
        """Live price/duration preview for the booking form."""
        try:
            service = Service.objects.get(pk=request.query_params.get("service"))
            quantity = request.query_params.get("quantity")
            duration, amount = services.compute_pricing(service, quantity)
        except (Service.DoesNotExist, ValueError, TypeError, ArithmeticError):
            raise BusinessError("Choose a service and a valid quantity.", code="validation_error", status_code=400)
        return Response({
            "billing_unit": service.billing_unit, "rate": service.unit_price, "quantity": float(quantity),
            "estimated_amount": amount, "estimated_duration_hours": duration,
            "requirements": services.describe_requirements(service),
        })

    @extend_schema(request=ScheduleSerializer, responses={200: dict})
    @action(detail=True, methods=["post"])
    def schedule(self, request, pk=None):
        """Allocate machines + operator for this booking (earliest feasible slot, or a manual `start`)."""
        booking = self.get_object()
        data = ScheduleSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        result = scheduler.allocate_booking(booking, fixed_start=data.validated_data.get("start"))
        if not result.scheduled:
            raise BusinessError(result.message, code="no_capacity", details={"explanation": result.explanation})  # booking stays Pending
        return Response({"message": result.message, "booking": self._fresh(booking), "explanation": result.explanation})

    @extend_schema(request=StartSerializer, responses={200: BookingSerializer})
    @action(detail=True, methods=["post"])
    def start(self, request, pk=None):
        booking = self.get_object()
        self._check_operator_owns(request, booking)
        data = StartSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        services.start_booking(booking, **data.validated_data)
        return Response(self._fresh(booking))

    @extend_schema(request=CompleteSerializer, responses={200: BookingSerializer})
    @action(detail=True, methods=["post"])
    def complete(self, request, pk=None):
        booking = self.get_object()
        self._check_operator_owns(request, booking)
        data = CompleteSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        services.complete_booking(booking, **data.validated_data)
        return Response(self._fresh(booking))

    @extend_schema(request=None, responses={200: BookingSerializer})
    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        services.cancel_booking(self.get_object())
        return Response(self._fresh(self.get_object()))
