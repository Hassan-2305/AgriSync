from datetime import datetime, time, timedelta

from django.conf import settings
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import viewsets
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsManager, ManagerOrOperatorReadOnly
from bookings.models import Booking
from config.exceptions import BusinessError

from . import autopilot, engine, scheduler
from .models import OperatorLeave, Reservation, SchedulePlan, SchedulingConfig
from .serializers import (ApplyRequestSerializer, MoveRequestSerializer, OperatorLeaveSerializer, PreviewRequestSerializer,
                          ReservationSerializer, SchedulePlanSerializer, SchedulingConfigSerializer)


class ReservationViewSet(viewsets.ReadOnlyModelViewSet):
    """Read-only: reservations are only created/released by the scheduler and booking cancellation."""

    queryset = Reservation.objects.select_related("booking__farmer__village", "booking__service", "equipment", "operator")
    serializer_class = ReservationSerializer
    filterset_fields = ["equipment", "operator", "booking"]
    pagination_class = None

    @extend_schema(parameters=[
        OpenApiParameter("date_from", str, description="YYYY-MM-DD, keep reservations that end after this day starts"),
        OpenApiParameter("date_to", str, description="YYYY-MM-DD (inclusive)"),
    ])
    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)

    def get_queryset(self):
        qs = super().get_queryset()
        user = self.request.user
        if user.role != "manager":  # operators only ever see the jobs they are assigned to
            qs = qs.filter(booking__reservations__operator__user=user).distinct()
        date_from, date_to = self.request.query_params.get("date_from"), self.request.query_params.get("date_to")
        if date_from:
            day = datetime.strptime(date_from, "%Y-%m-%d").date()
            qs = qs.filter(end__gt=timezone.make_aware(datetime.combine(day, time.min)))
        if date_to:
            day = datetime.strptime(date_to, "%Y-%m-%d").date() + timedelta(days=1)
            qs = qs.filter(start__lt=timezone.make_aware(datetime.combine(day, time.min)))
        return qs


class AutoAllocateView(APIView):
    """POST {} to schedule every pending booking (queue order), or {"booking_ids": [1,2]} for specific ones."""

    permission_classes = [IsManager]

    @extend_schema(request={"application/json": {"type": "object", "properties": {"booking_ids": {"type": "array", "items": {"type": "integer"}}}}},
                   responses={200: dict})
    def post(self, request):
        results = scheduler.allocate_pending_bookings(request.data.get("booking_ids"))
        scheduled = sum(1 for r in results if r.scheduled)
        return Response({
            "total": len(results),
            "scheduled": scheduled,
            "unscheduled": len(results) - scheduled,
            "results": [r.as_dict() for r in results],
        })


class OperatorLeaveViewSet(viewsets.ModelViewSet):
    """Operator leave / unavailability. Manager only. Leave is a HARD constraint for the scheduler."""

    queryset = OperatorLeave.objects.select_related("operator")
    serializer_class = OperatorLeaveSerializer
    permission_classes = [IsManager]
    filterset_fields = ["operator"]
    pagination_class = None


class SchedulingConfigView(APIView):
    """GET / PATCH the live scheduling preferences (weights, urgency, travel buffer). Manager only."""

    permission_classes = [IsManager]

    @extend_schema(responses=SchedulingConfigSerializer)
    def get(self, request):
        return Response(SchedulingConfigSerializer(SchedulingConfig.load()).data)

    @extend_schema(request=SchedulingConfigSerializer, responses=SchedulingConfigSerializer)
    def patch(self, request):
        ser = SchedulingConfigSerializer(SchedulingConfig.load(), data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        return Response(ser.data)


class PreviewView(APIView):
    """POST {booking_ids?} -> a proposed plan with a full explanation per item. Writes NO reservations."""

    permission_classes = [IsManager]

    @extend_schema(request=PreviewRequestSerializer, responses=SchedulePlanSerializer)
    def post(self, request):
        data = PreviewRequestSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        plan = scheduler.preview_plan(data.validated_data.get("booking_ids"), user=request.user)
        return Response(SchedulePlanSerializer(plan).data)


class ApplyView(APIView):
    """POST {plan_id, booking_ids?} -> re-validate every proposed item against current state, then write what still fits."""

    permission_classes = [IsManager]

    @extend_schema(request=ApplyRequestSerializer, responses=SchedulePlanSerializer)
    def post(self, request):
        data = ApplyRequestSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        plan = SchedulePlan.objects.filter(pk=data.validated_data["plan_id"]).first()
        if not plan:
            raise BusinessError("That plan does not exist.", code="not_found", status_code=404)
        plan = scheduler.apply_plan(plan, data.validated_data.get("booking_ids"))
        return Response(SchedulePlanSerializer(plan).data)


def _booking_or_404(pk):
    booking = Booking.objects.filter(pk=pk).first()
    if not booking:
        raise BusinessError("That booking does not exist.", code="not_found", status_code=404)
    return booking


class ValidateMoveView(APIView):
    """Dry run: can this scheduled booking move to another start / other machines? Never writes."""

    permission_classes = [IsManager]

    @extend_schema(request=MoveRequestSerializer, responses={200: dict})
    def post(self, request):
        data = MoveRequestSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        v = data.validated_data
        return Response(scheduler.validate_move(_booking_or_404(v["booking"]), v.get("start"), v.get("equipment_ids"), v.get("operator_id")))


class RescheduleView(APIView):
    """Manager-approved move of a scheduled booking (validated by the same engine, atomic)."""

    permission_classes = [IsManager]

    @extend_schema(request=MoveRequestSerializer, responses={200: dict})
    def post(self, request):
        data = MoveRequestSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        v = data.validated_data
        booking = scheduler.reschedule_booking(_booking_or_404(v["booking"]), v.get("start"), v.get("equipment_ids"), v.get("operator_id"))
        return Response({"message": f"{booking.reference} moved to {engine.stamp(booking.scheduled_start)}.",
                         "booking": booking.id, "start": booking.scheduled_start, "end": booking.scheduled_end})


class BoardView(APIView):
    """Everything the Dispatch board needs for a date range in one call (reservations, travel buffers, leave, queue, conflicts)."""

    permission_classes = [ManagerOrOperatorReadOnly]

    @extend_schema(parameters=[OpenApiParameter("date_from", str), OpenApiParameter("date_to", str)], responses={200: dict})
    def get(self, request):
        try:
            d1 = datetime.strptime(request.query_params.get("date_from", ""), "%Y-%m-%d").date()
            d2 = datetime.strptime(request.query_params.get("date_to", ""), "%Y-%m-%d").date()
        except ValueError:
            d1 = d2 = timezone.localdate()
        start = timezone.make_aware(datetime.combine(d1, time.min))
        end = timezone.make_aware(datetime.combine(d2 + timedelta(days=1), time.min))
        manager = request.user.role == "manager"
        qs = Reservation.objects.filter(end__gt=start, start__lt=end).select_related(
            "booking__farmer__village", "booking__service", "booking__field__village", "equipment", "operator")
        if not manager:
            qs = qs.filter(booking__reservations__operator__user=request.user).distinct()
        rows = list(qs)
        leaves = OperatorLeave.objects.filter(end_date__gte=d1, start_date__lte=d2).select_related("operator")
        payload = dict(
            range=dict(date_from=d1, date_to=d2),
            reservations=ReservationSerializer(rows, many=True).data,
            travel=engine.travel_segments(rows),
            leaves=OperatorLeaveSerializer(leaves, many=True).data,
            depot=dict(name=settings.DEPOT_NAME, lat=settings.DEPOT_LAT, lon=settings.DEPOT_LON, travel_speed_kmph=settings.TRAVEL_SPEED_KMPH),
            travel_note="Travel times are estimates: straight-line distance at an average speed, not road routing.",
        )
        if manager:
            cfg = SchedulingConfig.load()
            pending = Booking.objects.filter(status=Booking.Status.PENDING).select_related("service", "farmer__village", "field")
            payload["queue"] = [dict(
                id=b.id, reference=b.reference, farmer_name=b.farmer.name, village_name=b.farmer.village.name, service_name=b.service.name,
                requested_date=b.requested_date, needed_by=b.needed_by, created_at=b.created_at, urgency_reason=b.urgency_reason,
                estimated_duration_hours=b.estimated_duration_hours, quantity=b.quantity, billing_unit=b.service.billing_unit,
                field_name=b.field.name if b.field_id else None, **info) for b, info in engine.queue_order(pending, cfg)]
            payload["conflicts"] = autopilot.find_conflicts()
            payload["config"] = SchedulingConfigSerializer(cfg).data
        return Response(payload)


class AutopilotView(APIView):
    """Recommendations computed from live data: blocked requests, urgent work, conflicts with suggested moves."""

    permission_classes = [IsManager]

    @extend_schema(responses={200: dict})
    def get(self, request):
        return Response({"recommendations": autopilot.recommendations(), "generated_at": timezone.now()})
