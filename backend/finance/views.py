from django.db.models import DecimalField, F, Sum
from django.db.models.functions import Coalesce
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from accounts.permissions import IsManager

from .models import Invoice, Payment
from .serializers import InvoiceSerializer, PaymentSerializer
from .services import record_payment


class InvoiceViewSet(viewsets.ReadOnlyModelViewSet):
    """Invoices are created automatically when a job completes; the only write is recording payments."""

    queryset = Invoice.objects.select_related("booking__service", "farmer__village").prefetch_related("payments")
    serializer_class = InvoiceSerializer
    permission_classes = [IsManager]
    filterset_fields = ["status", "farmer"]
    search_fields = ["reference", "farmer__name", "booking__reference"]
    ordering_fields = ["created_at", "total_amount", "amount_paid"]

    @extend_schema(request=PaymentSerializer, responses={201: InvoiceSerializer})
    @action(detail=True, methods=["post"], url_path="payments")
    def payments(self, request, pk=None):
        invoice = self.get_object()
        serializer = PaymentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        record_payment(invoice, **serializer.validated_data)
        invoice.refresh_from_db()
        return Response(InvoiceSerializer(invoice).data, status=status.HTTP_201_CREATED)

    @extend_schema(responses={200: dict})
    @action(detail=False, methods=["get"])
    def summary(self, request):
        money = DecimalField(max_digits=14, decimal_places=2)
        totals = Invoice.objects.aggregate(
            invoiced=Coalesce(Sum("total_amount"), 0, output_field=money),
            collected=Coalesce(Sum("amount_paid"), 0, output_field=money),
        )
        totals["outstanding"] = totals["invoiced"] - totals["collected"]
        return Response(totals)
