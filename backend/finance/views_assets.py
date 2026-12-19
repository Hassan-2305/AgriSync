from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsManager
from config.exceptions import BusinessError

from . import assets
from .models import EmiPayment, EquipmentAsset, SubsidyClaim
from .serializers import AssetSerializer, EmiSerializer, SubsidyClaimInputSerializer, SubsidyClaimSerializer


class AssetViewSet(viewsets.ModelViewSet):
    permission_classes = [IsManager]
    serializer_class = AssetSerializer
    pagination_class = None
    queryset = EquipmentAsset.objects.select_related("equipment").prefetch_related("emis", "subsidy_claims__history")
    http_method_names = ["get", "post", "patch", "head", "options"]

    def list(self, request, *args, **kwargs):
        assets.sync_overdue()
        return super().list(request, *args, **kwargs)

    @action(detail=True, methods=["post"], url_path="generate-schedule")
    def generate_schedule(self, request, pk=None):
        asset = self.get_object()
        assets.generate_emi_schedule(asset)
        return Response(AssetSerializer(self.get_queryset().get(pk=asset.pk)).data, status=status.HTTP_201_CREATED)


class EmiViewSet(viewsets.GenericViewSet):
    permission_classes = [IsManager]
    serializer_class = EmiSerializer
    queryset = EmiPayment.objects.select_related("asset")

    @action(detail=True, methods=["post"], url_path="mark-paid")
    def mark_paid(self, request, pk=None):
        emi = assets.mark_emi_paid(self.get_object(), reference=request.data.get("reference", ""))
        return Response(EmiSerializer(emi).data)


class ObligationsView(APIView):
    """Upcoming (default 30 days) and overdue EMIs."""

    permission_classes = [IsManager]

    def get(self, request):
        try:
            days = max(1, min(int(request.query_params.get("days", 30)), 365))
        except ValueError:
            raise BusinessError("days must be a number.", code="validation_error", status_code=400)
        data = assets.obligations(days)
        return Response({
            "days": days, "overdue": EmiSerializer(data["overdue"], many=True).data, "upcoming": EmiSerializer(data["upcoming"], many=True).data,
            "overdue_total": data["overdue_total"], "upcoming_total": data["upcoming_total"],
        })


class SubsidyClaimViewSet(viewsets.ModelViewSet):
    permission_classes = [IsManager]
    serializer_class = SubsidyClaimSerializer
    pagination_class = None
    queryset = SubsidyClaim.objects.select_related("asset").prefetch_related("history__created_by")
    http_method_names = ["get", "post", "head", "options"]

    def create(self, request, *args, **kwargs):
        serializer = SubsidyClaimInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        claim = assets.create_subsidy_claim(user=request.user, **serializer.validated_data)
        return Response(SubsidyClaimSerializer(claim).data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=["post"])
    def advance(self, request, pk=None):
        claim = assets.advance_subsidy(
            self.get_object(), request.data.get("status", ""), note=request.data.get("note", ""), user=request.user,
            actual_received=request.data.get("actual_received"), application_reference=request.data.get("application_reference"),
        )
        return Response(SubsidyClaimSerializer(claim).data)

    @action(detail=True, methods=["post"])
    def document(self, request, pk=None):
        name = (request.data.get("name") or "").strip()
        if not name:
            raise BusinessError("Document name is required.", code="validation_error", status_code=400)
        claim = assets.set_document(self.get_object(), name=name, received=bool(request.data.get("received", True)))
        return Response(SubsidyClaimSerializer(claim).data)
