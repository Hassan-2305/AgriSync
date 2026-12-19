from drf_spectacular.utils import extend_schema
from rest_framework.response import Response
from rest_framework.views import APIView

from .services import build_dashboard


class DashboardView(APIView):
    @extend_schema(responses={200: dict})
    def get(self, request):
        data = build_dashboard()
        if request.user.role != "manager":
            data["finance"] = None  # money figures are manager-only
        return Response(data)
