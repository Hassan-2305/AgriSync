from drf_spectacular.utils import extend_schema
from rest_framework.response import Response
from rest_framework.views import APIView

from analytics.ranges import range_from_request

from .services import build_dashboard


class DashboardView(APIView):
    """GET /dashboard/?range=today|week|month|season|custom&start=YYYY-MM-DD&end=YYYY-MM-DD (default: this month).
    The original response keys are unchanged; `range`, `kpis` and `warnings` are added."""

    @extend_schema(responses={200: dict})
    def get(self, request):
        is_manager = request.user.role == "manager"
        rng = range_from_request(request, "month")
        data = build_dashboard(rng, include_money=is_manager)
        if not is_manager:
            data["finance"] = None  # money figures are manager-only
        return Response(data)
