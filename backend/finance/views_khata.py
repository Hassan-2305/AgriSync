from datetime import date

from django.shortcuts import get_object_or_404
from rest_framework import serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsManager
from farmers.models import Farmer

from . import khata, services
from .models import ReminderLog
from .serializers import InvoiceSerializer, PaymentSerializer, ReminderLogSerializer


def _date(request, name):
    raw = request.query_params.get(name)
    if not raw:
        return None
    try:
        return date.fromisoformat(raw)
    except ValueError:
        raise serializers.ValidationError({name: "Use YYYY-MM-DD."})


class KhataListView(APIView):
    """GET /finance/khata/?search=&village=&owing=1 - farmers with their dues (manager only)."""

    permission_classes = [IsManager]

    def get(self, request):
        rows = khata.farmer_list(
            search=request.query_params.get("search", "").strip(), village=request.query_params.get("village") or None,
            only_owing=request.query_params.get("owing") in ("1", "true"),
        )
        return Response({"results": [
            {"id": f.id, "name": f.name, "phone": f.phone, "village": f.village.name, "village_id": f.village_id,
             "outstanding": f.outstanding, "overdue": f.overdue, "open_invoices": f.open_invoices}
            for f in rows
        ]})


class KhataVillagesView(APIView):
    permission_classes = [IsManager]

    def get(self, request):
        rows = khata.village_dues()
        return Response({"results": rows, "total_outstanding": sum((r["outstanding"] for r in rows), 0),
                         "note": "Invoice dues for completed jobs. Tool-rental dues appear in each farmer's ledger."})


class KhataDetailView(APIView):
    """GET /finance/khata/<farmer_id>/?date_from=&date_to= - ledger with running balance, open invoices, reminder log."""

    permission_classes = [IsManager]

    def get(self, request, farmer_id):
        farmer = get_object_or_404(Farmer.objects.select_related("village"), pk=farmer_id)
        led = khata.ledger(farmer, _date(request, "date_from"), _date(request, "date_to"))
        open_invs = khata.open_invoices(farmer)
        return Response({
            "farmer": {"id": farmer.id, "name": farmer.name, "phone": farmer.phone, "village": farmer.village.name, "village_id": farmer.village_id},
            "summary": khata.farmer_summary(farmer),
            "ledger": led,
            "open_invoices": InvoiceSerializer(open_invs, many=True).data,
            "reminders": ReminderLogSerializer(ReminderLog.objects.filter(farmer=farmer).select_related("created_by")[:20], many=True).data,
            "upi_note": "UPI payments are recorded from the UTR/reference staff enter. KrishiFlow does not process or verify UPI.",
        })


class KhataStatementView(APIView):
    permission_classes = [IsManager]

    def get(self, request, farmer_id):
        farmer = get_object_or_404(Farmer.objects.select_related("village"), pk=farmer_id)
        return Response(khata.statement(farmer, _date(request, "date_from"), _date(request, "date_to")))


class KhataReminderView(APIView):
    """GET = draft texts (never sent). POST = staff say they sent one manually -> ReminderLog row."""

    permission_classes = [IsManager]

    def get(self, request, farmer_id):
        farmer = get_object_or_404(Farmer, pk=farmer_id)
        return Response(khata.reminder_drafts(farmer))

    def post(self, request, farmer_id):
        farmer = get_object_or_404(Farmer, pk=farmer_id)
        language = request.data.get("language", "hi")
        if language not in ("hi", "en"):
            raise serializers.ValidationError({"language": "Use 'hi' or 'en'."})
        drafts = khata.reminder_drafts(farmer)
        text = drafts["hindi" if language == "hi" else "english"]["text"]
        log = khata.log_reminder_sent(farmer, language=language, text=text, user=request.user)
        return Response(ReminderLogSerializer(log).data, status=status.HTTP_201_CREATED)


class KhataPaymentView(APIView):
    """POST /finance/khata/<id>/payments/ - one payment applied to the farmer's oldest open invoices first."""

    permission_classes = [IsManager]

    def post(self, request, farmer_id):
        farmer = get_object_or_404(Farmer, pk=farmer_id)
        serializer = PaymentSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        payments, replayed = services.record_farmer_payment(
            farmer, amount=data["amount"], method=data["method"], reference=data.get("reference", ""),
            paid_at=data.get("paid_at"), idempotency_key=data.get("idempotency_key"), recorded_by=request.user,
        )
        return Response({
            "replayed": replayed,
            "applied": [{"invoice": p.invoice.reference, "invoice_id": p.invoice_id, "amount": p.amount} for p in payments],
        }, status=status.HTTP_200_OK if replayed else status.HTTP_201_CREATED)
