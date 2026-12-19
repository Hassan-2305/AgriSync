from rest_framework import serializers

from .models import (
    CreditNote, EmiPayment, EquipmentAsset, FinanceSetting, Invoice, InvoiceLine, PayPeriod, Payment, ReminderLog,
    SubsidyClaim, SubsidyStatusEvent, WageEntry,
)


class PaymentSerializer(serializers.ModelSerializer):
    idempotency_key = serializers.CharField(max_length=100, required=False, allow_blank=True, allow_null=True)

    class Meta:
        model = Payment
        fields = ["id", "invoice", "amount", "method", "paid_at", "reference", "idempotency_key"]
        read_only_fields = ["id", "invoice"]
        extra_kwargs = {"paid_at": {"required": False}}
        # The unique key is handled by finance.services (replays return the first payment), not as a form error.
        validators = []

    def validate_idempotency_key(self, value):
        return value or None


class InvoiceLineSerializer(serializers.ModelSerializer):
    authorised_by_name = serializers.CharField(source="authorised_by.username", read_only=True)

    class Meta:
        model = InvoiceLine
        fields = ["id", "kind", "description", "amount", "reason", "authorised_by_name", "created_at"]


class InvoiceLineInputSerializer(serializers.Serializer):
    kind = serializers.ChoiceField(choices=InvoiceLine.Kind.choices)
    description = serializers.CharField(max_length=200)
    amount = serializers.DecimalField(max_digits=12, decimal_places=2)
    reason = serializers.CharField(max_length=300)


class CreditNoteSerializer(serializers.ModelSerializer):
    authorised_by_name = serializers.CharField(source="authorised_by.username", read_only=True)

    class Meta:
        model = CreditNote
        fields = ["id", "reference", "amount", "reason", "authorised_by_name", "created_at"]


class CreditNoteInputSerializer(serializers.Serializer):
    amount = serializers.DecimalField(max_digits=12, decimal_places=2)
    reason = serializers.CharField(max_length=300)


class PaymentTermsSerializer(serializers.Serializer):
    due_date = serializers.DateField(required=False, allow_null=True)
    deferred_until_harvest = serializers.BooleanField(required=False)
    expected_payment_date = serializers.DateField(required=False, allow_null=True)


class InvoiceSerializer(serializers.ModelSerializer):
    outstanding = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)
    booking_reference = serializers.CharField(source="booking.reference", read_only=True)
    farmer_name = serializers.CharField(source="farmer.name", read_only=True)
    village_name = serializers.CharField(source="farmer.village.name", read_only=True)
    service_name = serializers.CharField(source="booking.service.name", read_only=True)
    billing_unit = serializers.CharField(source="booking.service.billing_unit", read_only=True)
    quantity = serializers.DecimalField(source="booking.actual_quantity", max_digits=8, decimal_places=2, read_only=True)
    rate = serializers.DecimalField(source="booking.agreed_rate", max_digits=10, decimal_places=2, read_only=True)
    payments = PaymentSerializer(many=True, read_only=True)
    lines = InvoiceLineSerializer(many=True, read_only=True)
    credit_notes = CreditNoteSerializer(many=True, read_only=True)
    overdue = serializers.SerializerMethodField()
    work = serializers.SerializerMethodField()

    class Meta:
        model = Invoice
        fields = [
            "id", "reference", "booking", "booking_reference", "farmer", "farmer_name", "village_name",
            "service_name", "billing_unit", "quantity", "rate", "total_amount", "amount_paid", "outstanding",
            "status", "created_at", "payments",
            "base_amount", "extra_charges", "discount_amount", "tax_rate", "tax_amount", "credited_amount", "tax_note",
            "due_date", "deferred_until_harvest", "expected_payment_date", "overdue", "lines", "credit_notes", "work",
        ]

    def get_overdue(self, obj):
        from django.utils import timezone

        return bool(obj.outstanding > 0 and obj.due_date and obj.due_date < timezone.localdate())

    def get_work(self, obj):
        """What was actually done (only in the detail view; the list stays light)."""
        if not self.context.get("detail"):
            return None
        from .khata import invoice_job_row

        row = invoice_job_row(obj)
        return {k: row[k] for k in ("hours_on_job", "meter_start", "meter_end", "execution")} | {
            "actual_start": obj.booking.actual_start, "actual_end": obj.booking.actual_end, "job_date": row["date"],
        }


class ReminderLogSerializer(serializers.ModelSerializer):
    created_by_name = serializers.CharField(source="created_by.username", read_only=True, default="")

    class Meta:
        model = ReminderLog
        fields = ["id", "channel", "language", "text", "amount_outstanding", "created_by_name", "created_at"]


class FinanceSettingSerializer(serializers.ModelSerializer):
    class Meta:
        model = FinanceSetting
        exclude = ["id"]


class PayPeriodSerializer(serializers.ModelSerializer):
    entry_count = serializers.IntegerField(read_only=True, default=0)
    total_amount = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True, default=0)

    class Meta:
        model = PayPeriod
        fields = ["id", "start", "end", "status", "approved_at", "entry_count", "total_amount"]
        read_only_fields = ["status", "approved_at"]

    def validate(self, attrs):
        if attrs["start"] > attrs["end"]:
            raise serializers.ValidationError("End date cannot be before the start date.")
        return attrs


class WageEntrySerializer(serializers.ModelSerializer):
    operator_name = serializers.CharField(source="operator.name", read_only=True)
    booking_reference = serializers.CharField(source="booking.reference", read_only=True)
    service_name = serializers.CharField(source="booking.service.name", read_only=True)

    class Meta:
        model = WageEntry
        fields = [
            "id", "period", "operator", "operator_name", "booking", "booking_reference", "service_name", "work_date",
            "approved_hours", "regular_hours", "overtime_hours", "rate", "overtime_multiplier", "amount", "source",
            "status", "paid_at", "payment_method", "payment_reference",
        ]


class PayInputSerializer(serializers.Serializer):
    method = serializers.ChoiceField(choices=[("cash", "Cash"), ("upi", "UPI")])
    reference = serializers.CharField(max_length=60, required=False, allow_blank=True, default="")
    operator = serializers.IntegerField(required=False)


class EmiSerializer(serializers.ModelSerializer):
    asset_name = serializers.CharField(source="asset.name", read_only=True)

    class Meta:
        model = EmiPayment
        fields = ["id", "asset", "asset_name", "sequence", "due_date", "amount", "status", "paid_at", "reference"]


class SubsidyEventSerializer(serializers.ModelSerializer):
    created_by_name = serializers.CharField(source="created_by.username", read_only=True, default="")

    class Meta:
        model = SubsidyStatusEvent
        fields = ["id", "from_status", "to_status", "note", "created_by_name", "created_at"]


class SubsidyClaimSerializer(serializers.ModelSerializer):
    asset_name = serializers.CharField(source="asset.name", read_only=True)
    history = SubsidyEventSerializer(many=True, read_only=True)
    documents_received = serializers.SerializerMethodField()
    documents_total = serializers.SerializerMethodField()
    disclaimer = serializers.SerializerMethodField()

    class Meta:
        model = SubsidyClaim
        fields = [
            "id", "asset", "asset_name", "scheme_name", "subsidy_percent", "eligible_cost", "expected_amount", "actual_received",
            "application_reference", "documents", "documents_received", "documents_total", "status", "notes", "history",
            "created_at", "updated_at", "disclaimer",
        ]
        read_only_fields = ["expected_amount", "actual_received", "status", "documents"]

    def get_documents_received(self, obj):
        return sum(1 for d in obj.documents if d.get("received"))

    def get_documents_total(self, obj):
        return len(obj.documents)

    def get_disclaimer(self, obj):
        return "Example scheme and percentage for tracking only - verify eligibility and amount with the scheme authority."


class SubsidyClaimInputSerializer(serializers.Serializer):
    asset = serializers.PrimaryKeyRelatedField(queryset=EquipmentAsset.objects.all())
    scheme_name = serializers.CharField(max_length=150)
    subsidy_percent = serializers.DecimalField(max_digits=5, decimal_places=2, min_value=0, max_value=100, required=False, default=40)
    eligible_cost = serializers.DecimalField(max_digits=12, decimal_places=2, required=False, min_value=1)
    application_reference = serializers.CharField(max_length=80, required=False, allow_blank=True, default="")
    notes = serializers.CharField(max_length=300, required=False, allow_blank=True, default="")


class AssetSerializer(serializers.ModelSerializer):
    equipment_name = serializers.CharField(source="equipment.name", read_only=True, default=None)
    emis = EmiSerializer(many=True, read_only=True)
    subsidy_claims = SubsidyClaimSerializer(many=True, read_only=True)
    emis_paid = serializers.SerializerMethodField()
    emi_total_remaining = serializers.SerializerMethodField()

    class Meta:
        model = EquipmentAsset
        fields = [
            "id", "name", "equipment", "equipment_name", "purchase_cost", "purchase_date", "financed_amount", "lender",
            "emi_amount", "first_due_date", "tenure_months", "notes", "emis", "emis_paid", "emi_total_remaining", "subsidy_claims",
        ]

    def get_emis_paid(self, obj):
        return sum(1 for e in obj.emis.all() if e.status == "paid")

    def get_emi_total_remaining(self, obj):
        return sum((e.amount for e in obj.emis.all() if e.status != "paid"), 0)
