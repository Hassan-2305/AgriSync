from django.db.models import Count, DecimalField, Sum
from django.db.models.functions import Coalesce
from django.shortcuts import get_object_or_404
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsManager
from equipment.models import Operator

from . import payroll
from .models import FinanceSetting, PayPeriod, WageEntry
from .serializers import FinanceSettingSerializer, PayInputSerializer, PayPeriodSerializer, WageEntrySerializer


class PayPeriodViewSet(mixins.CreateModelMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """Manager only. Operators have no access to wages through the API."""

    permission_classes = [IsManager]
    serializer_class = PayPeriodSerializer
    pagination_class = None

    def get_queryset(self):
        return PayPeriod.objects.annotate(
            entry_count=Count("entries"),
            total_amount=Coalesce(Sum("entries__amount"), 0, output_field=DecimalField(max_digits=12, decimal_places=2)),
        )

    @action(detail=True, methods=["get"])
    def summary(self, request, pk=None):
        period = self.get_object()
        entries = WageEntry.objects.filter(period=period).select_related("operator", "booking__service")
        return Response({
            "period": PayPeriodSerializer(period).data,
            "summary": payroll.period_summary(period),
            "entries": WageEntrySerializer(entries, many=True).data,
            "rules": {k: getattr(FinanceSetting.get(), k) for k in ("overtime_after_hours_per_day", "overtime_multiplier")},
        })

    @action(detail=True, methods=["post"])
    def generate(self, request, pk=None):
        result = payroll.generate_wages(self.get_object())
        return Response({
            "created": len(result["created"]), "already_had_entry": result["existing"], "skipped": result["skipped"],
        }, status=status.HTTP_201_CREATED if result["created"] else status.HTTP_200_OK)

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        period = payroll.approve_period(self.get_object())
        return Response(PayPeriodSerializer(self.get_queryset().get(pk=period.pk)).data)

    @action(detail=True, methods=["post"])
    def pay(self, request, pk=None):
        serializer = PayInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        operator = None
        if "operator" in serializer.validated_data:
            operator = get_object_or_404(Operator, pk=serializer.validated_data["operator"])
        paid = payroll.pay_period(self.get_object(), method=serializer.validated_data["method"],
                                  reference=serializer.validated_data["reference"], operator=operator)
        return Response({"paid_entries": paid, "period": PayPeriodSerializer(self.get_queryset().get(pk=pk)).data})


class OperatorEarningsView(APIView):
    permission_classes = [IsManager]

    def get(self, request, operator_id):
        operator = get_object_or_404(Operator, pk=operator_id)
        entries, totals = payroll.operator_earnings(operator)
        return Response({
            "operator": {"id": operator.id, "name": operator.name, "wage_rate": operator.wage_rate},
            "totals": {"earned": totals["earned"], "paid": totals["paid"], "unpaid": totals["earned"] - totals["paid"], "hours": totals["hours"]},
            "entries": WageEntrySerializer(entries[:100], many=True).data,
        })


class FinanceSettingView(APIView):
    permission_classes = [IsManager]

    def get(self, request):
        return Response(FinanceSettingSerializer(FinanceSetting.get()).data)

    def patch(self, request):
        serializer = FinanceSettingSerializer(FinanceSetting.get(), data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(serializer.data)
