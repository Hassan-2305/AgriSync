from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.response import Response
from rest_framework.views import APIView

from . import services


class GlobalSearchView(APIView):
    """GET /search/?q=<text>&limit=<per group, default 5, max 10>. Grouped, role-aware, read-only."""

    @extend_schema(
        parameters=[OpenApiParameter("q", str, description="At least 2 characters"), OpenApiParameter("limit", int)],
        responses={200: dict},
    )
    def get(self, request):
        q = (request.query_params.get("q") or "").strip()
        try:
            limit = max(1, min(int(request.query_params.get("limit", 5)), 10))
        except ValueError:
            limit = 5
        return Response(services.search(request.user, q, limit))
