from django.db.models import Prefetch
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsManager, ManagerOrOperatorReadOnly
from config.exceptions import BusinessError

from . import services
from .models import OPEN_STATUSES, ToolPolicy, ToolRental, ToolUnit
from .serializers import (CheckoutSerializer, NoteSerializer, PaymentInSerializer, ReturnSerializer, SettleSerializer,
                          ToolPolicySerializer, ToolRentalSerializer, ToolUnitSerializer, is_manager)

MANAGER_ONLY_RENTAL_ACTIONS = ("settlement_preview", "settle", "pay_balance", "mark_unreachable", "write_off", "summary")


class ToolUnitViewSet(viewsets.ModelViewSet):
    """Inventory board. Status `overdue` is derived at read time (see display_status)."""
    serializer_class = ToolUnitSerializer
    pagination_class = None
    filterset_fields = ["kind", "status"]
    search_fields = ["code", "name"]
    http_method_names = ["get", "post", "patch", "head", "options"]

    def get_queryset(self):
        open_rentals = ToolRental.objects.filter(status__in=OPEN_STATUSES).select_related("farmer__village")
        return ToolUnit.objects.prefetch_related(Prefetch("rentals", queryset=open_rentals, to_attr="open_rentals"))

    @action(detail=True, methods=["get"])
    def history(self, request, pk=None):
        rentals = self.get_object().rentals.select_related("tool", "farmer__village").prefetch_related("photos")
        return Response(ToolRentalSerializer(rentals[:50], many=True, context={"request": request}).data)

    @action(detail=True, methods=["post"], url_path="set-status", permission_classes=[IsManager])
    def set_status(self, request, pk=None):
        new = request.data.get("status")
        allowed = {"available", "reserved", "damaged", "under_repair"}
        unit = self.get_object()
        if new not in allowed:
            raise BusinessError(f"Status must be one of {sorted(allowed)}.", code="validation_error", status_code=400)
        if unit.rentals.filter(status__in=OPEN_STATUSES).exists():
            raise BusinessError("This tool is currently with a farmer; return it first.", code="tool_unavailable")
        unit.status = new
        if "condition_notes" in request.data:
            unit.condition_notes = request.data["condition_notes"]
        unit.save(update_fields=["status", "condition_notes"])
        return Response(self.get_serializer(unit).data)


class ToolRentalViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    serializer_class = ToolRentalSerializer
    filterset_fields = ["status", "tool", "farmer"]
    search_fields = ["tool__code", "farmer__name", "farmer__phone", "farmer__village__name"]
    ordering_fields = ["checkout_at", "expected_return_date"]
    parser_classes = [JSONParser, MultiPartParser, FormParser]
    # Counter staff (operators) can check out, record returns and chase; money actions are manager-only.
    operator_actions = ("create", "return_tool")

    def get_queryset(self):
        qs = ToolRental.objects.select_related("tool", "farmer__village").prefetch_related("photos")
        if self.request.query_params.get("owing") == "1":  # settled rentals where the farmer still owes money
            qs = qs.filter(balance_due__gt=0)
        return qs

    def get_permissions(self):
        if self.action in MANAGER_ONLY_RENTAL_ACTIONS:
            return [IsManager()]
        return [ManagerOrOperatorReadOnly()]

    def _out(self, rental):
        rental = self.get_queryset().get(pk=rental.pk)
        return ToolRentalSerializer(rental, context={"request": self.request}).data

    @extend_schema(request=CheckoutSerializer, responses={201: ToolRentalSerializer})
    def create(self, request):
        s = CheckoutSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        manager = is_manager(request)
        if "deposit_amount" in d and not manager:
            raise BusinessError("Only a manager can change the deposit amount.", code="forbidden", status_code=403)
        rental = services.checkout_tool(
            tool_id=d["tool"].pk, farmer=d["farmer"], expected_return_date=d["expected_return_date"], user=request.user,
            deposit_collected=d["deposit_collected"], deposit_method=d.get("deposit_method", ""),
            deposit_amount=d.get("deposit_amount"), initial_condition=d["initial_condition"],
            initial_notes=d["initial_notes"], photos=request.FILES.getlist("photos"))
        return Response(self._out(rental), status=status.HTTP_201_CREATED)

    @action(detail=False, methods=["get"], url_path="who-has-what")
    def who_has_what(self, request):
        """Every tool that is out, overdue first."""
        qs = self.get_queryset().filter(status__in=OPEN_STATUSES)
        rows = sorted(ToolRentalSerializer(qs, many=True, context={"request": request}).data,
                      key=lambda r: (-r["days_overdue"], r["expected_return_date"]))
        return Response(rows)

    @action(detail=False, methods=["get"])
    def summary(self, request):
        data = services.money_summary()
        open_rows = list(self.get_queryset().filter(status__in=OPEN_STATUSES))
        data["tools_out"] = len(open_rows)
        data["tools_overdue"] = sum(1 for r in open_rows if services.days_overdue(r) > 0)
        return Response(data)

    @extend_schema(request=ReturnSerializer, responses={200: ToolRentalSerializer})
    @action(detail=True, methods=["post"], url_path="return")
    def return_tool(self, request, pk=None):
        s = ReturnSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        d = s.validated_data
        manager = is_manager(request)
        if (d.get("damage_amount") or d["settle_now"]) and not manager:
            raise BusinessError("Only a manager can authorise damage charges or settle the deposit.", code="forbidden", status_code=403)
        rental = services.return_tool(
            self.get_object().pk, user=request.user, return_condition=d["return_condition"], return_notes=d["return_notes"],
            damage_description=d["damage_description"], returned_at=d.get("returned_at"),
            photos=request.FILES.getlist("photos"), damage_photos=request.FILES.getlist("damage_photos"))
        if d["settle_now"]:
            services.settle_rental(rental.pk, user=request.user, damage_amount=d.get("damage_amount") or 0,
                                   refund_method=d["refund_method"])
        return Response(self._out(rental))

    @action(detail=True, methods=["get"], url_path="settlement-preview")
    def settlement_preview(self, request, pk=None):
        rental = self.get_object()
        dmg = request.query_params.get("damage_amount")
        from decimal import Decimal, InvalidOperation
        try:
            dmg = Decimal(dmg) if dmg not in (None, "") else None
        except InvalidOperation:
            raise BusinessError("damage_amount must be a number.", code="validation_error", status_code=400)
        return Response(services.preview_settlement(rental, damage_amount=dmg))

    @extend_schema(request=SettleSerializer, responses={200: dict})
    @action(detail=True, methods=["post"])
    def settle(self, request, pk=None):
        s = SettleSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        rental, result = services.settle_rental(self.get_object().pk, user=request.user, **s.validated_data)
        return Response({"rental": self._out(rental), "settlement": result})

    @extend_schema(request=PaymentInSerializer, responses={201: dict})
    @action(detail=True, methods=["post"], url_path="pay-balance")
    def pay_balance(self, request, pk=None):
        s = PaymentInSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        out = services.record_payment(self.get_object().pk, **s.validated_data)
        return Response(out, status=status.HTTP_201_CREATED)

    @extend_schema(request=NoteSerializer, responses={200: ToolRentalSerializer})
    @action(detail=True, methods=["post"], url_path="mark-unreachable")
    def mark_unreachable(self, request, pk=None):
        s = NoteSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        return Response(self._out(services.mark_unreachable(self.get_object().pk, s.validated_data["note"])))

    @extend_schema(request=NoteSerializer, responses={200: ToolRentalSerializer})
    @action(detail=True, methods=["post"], url_path="write-off")
    def write_off(self, request, pk=None):
        s = NoteSerializer(data=request.data)
        s.is_valid(raise_exception=True)
        r = services.write_off(self.get_object().pk, user=request.user, loss_amount=s.validated_data["loss_amount"],
                               note=s.validated_data["note"])
        return Response(self._out(r))

    @action(detail=True, methods=["get"])
    def chase(self, request, pk=None):
        """Draft reminder text + tap-to-call / WhatsApp links. Nothing is sent by the app."""
        rental = self.get_object()
        if not rental.is_open:
            raise BusinessError("This tool is not out any more.", code="invalid_transition")
        return Response(services.chase_message(rental))


class ToolPolicyView(APIView):
    def get_permissions(self):
        return [IsManager()] if self.request.method not in ("GET", "HEAD", "OPTIONS") else [ManagerOrOperatorReadOnly()]

    @extend_schema(responses=ToolPolicySerializer)
    def get(self, request):
        return Response(ToolPolicySerializer(ToolPolicy.get()).data)

    @extend_schema(request=ToolPolicySerializer, responses=ToolPolicySerializer)
    def patch(self, request):
        s = ToolPolicySerializer(ToolPolicy.get(), data=request.data, partial=True)
        s.is_valid(raise_exception=True)
        s.save()
        return Response(s.data)
