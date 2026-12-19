from datetime import datetime, time, timedelta

from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import viewsets
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsManager
from django.utils import timezone

from . import scheduler
from .models import Reservation
from .serializers import ReservationSerializer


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
        date_from, date_to = self.request.query_params.get("date_from"), self.request.query_params.get("date_to")
        if date_from:
            day = datetime.strptime(date_from, "%Y-%m-%d").date()
            qs = qs.filter(end__gt=timezone.make_aware(datetime.combine(day, time.min)))
        if date_to:
            day = datetime.strptime(date_to, "%Y-%m-%d").date() + timedelta(days=1)
            qs = qs.filter(start__lt=timezone.make_aware(datetime.combine(day, time.min)))
        return qs


class AutoAllocateView(APIView):
    """POST {} to schedule every pending booking (FCFS), or {"booking_ids": [1,2]} for specific ones."""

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
