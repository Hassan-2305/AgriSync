from django.db.models import DecimalField, ExpressionWrapper, F, Q, Sum
from django.db.models.functions import Coalesce
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from accounts.permissions import IsManager

from .models import Invoice
from .serializers import (
    CreditNoteInputSerializer, CreditNoteSerializer, InvoiceLineInputSerializer, InvoiceLineSerializer, InvoiceSerializer,
    PaymentSerializer, PaymentTermsSerializer,
)
from . import services


class InvoiceViewSet(viewsets.ReadOnlyModelViewSet):
    """Invoices are created automatically when a job completes. Writes: payments, authorised adjustments, payment terms."""

    queryset = Invoice.objects.select_related("booking__service", "farmer__village").prefetch_related(
        "payments", "lines__authorised_by", "credit_notes__authorised_by"
    )
    serializer_class = InvoiceSerializer
    permission_classes = [IsManager]
    filterset_fields = ["status", "farmer"]
    search_fields = ["reference", "farmer__name", "booking__reference"]
    ordering_fields = ["created_at", "total_amount", "amount_paid", "due_date"]

    def get_queryset(self):
        qs = super().get_queryset()
        flag = self.request.query_params.get("overdue")
        if flag in ("1", "true"):
            qs = qs.filter(status__in=["unpaid", "partial"], due_date__lt=timezone.localdate())
        village = self.request.query_params.get("village")
        if village:
            qs = qs.filter(farmer__village_id=village)
        return qs

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        ctx["detail"] = self.action in ("retrieve", "payments", "lines", "credit_notes", "terms")
        return ctx

    def _fresh(self, invoice):
        invoice = self.get_queryset().get(pk=invoice.pk)
        return InvoiceSerializer(invoice, context=self.get_serializer_context()).data

    @extend_schema(request=PaymentSerializer, responses={201: InvoiceSerializer})
    @action(detail=True, methods=["post"], url_path="payments")
    def payments(self, request, pk=None):
        invoice = self.get_object()
        serializer = PaymentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payment = services.record_payment(invoice, recorded_by=request.user, **serializer.validated_data)
        replayed = getattr(payment, "replayed", False)
        body = self._fresh(invoice)
        body["replayed"] = replayed  # True = this exact submission was already recorded; nothing was added
        return Response(body, status=status.HTTP_200_OK if replayed else status.HTTP_201_CREATED)

    @extend_schema(request=InvoiceLineInputSerializer, responses={201: InvoiceSerializer})
    @action(detail=True, methods=["post"], url_path="lines")
    def lines(self, request, pk=None):
        invoice = self.get_object()
        serializer = InvoiceLineInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.add_invoice_line(invoice, user=request.user, **serializer.validated_data)
        return Response(self._fresh(invoice), status=status.HTTP_201_CREATED)

    @extend_schema(request=CreditNoteInputSerializer, responses={201: InvoiceSerializer})
    @action(detail=True, methods=["post"], url_path="credit-notes")
    def credit_notes(self, request, pk=None):
        invoice = self.get_object()
        serializer = CreditNoteInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.add_credit_note(invoice, user=request.user, **serializer.validated_data)
        return Response(self._fresh(invoice), status=status.HTTP_201_CREATED)

    @extend_schema(request=PaymentTermsSerializer, responses={200: InvoiceSerializer})
    @action(detail=True, methods=["post"], url_path="terms")
    def terms(self, request, pk=None):
        invoice = self.get_object()
        serializer = PaymentTermsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        services.set_payment_terms(invoice, **serializer.validated_data)
        return Response(self._fresh(invoice))

    @extend_schema(responses={200: dict})
    @action(detail=False, methods=["get"])
    def summary(self, request):
        money = DecimalField(max_digits=14, decimal_places=2)
        owed = ExpressionWrapper(F("total_amount") - F("amount_paid"), output_field=money)
        open_q = Q(status__in=["unpaid", "partial"])
        totals = Invoice.objects.aggregate(
            invoiced=Coalesce(Sum("total_amount"), 0, output_field=money),
            collected=Coalesce(Sum("amount_paid"), 0, output_field=money),
            overdue=Coalesce(Sum(owed, filter=open_q & Q(due_date__lt=timezone.localdate())), 0, output_field=money),
            deferred=Coalesce(Sum(owed, filter=open_q & Q(deferred_until_harvest=True)), 0, output_field=money),
        )
        totals["outstanding"] = totals["invoiced"] - totals["collected"]
        return Response(totals)
