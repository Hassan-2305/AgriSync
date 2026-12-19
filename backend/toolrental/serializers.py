from decimal import Decimal
from rest_framework import serializers

from . import services
from .models import ToolPolicy, ToolRental, ToolRentalPhoto, ToolUnit

MONEY_FIELDS = ("damage_amount", "balance_due", "settlement")


def is_manager(request):
    return bool(request and request.user.is_authenticated and request.user.role == "manager")


class ToolPolicySerializer(serializers.ModelSerializer):
    class Meta:
        model = ToolPolicy
        exclude = ["id"]


class PhotoSerializer(serializers.ModelSerializer):
    url = serializers.SerializerMethodField()

    class Meta:
        model = ToolRentalPhoto
        fields = ["id", "stage", "url", "caption", "created_at"]

    def get_url(self, obj):
        return obj.image.url  # relative /media/... (same origin through the dev proxy)


class ToolUnitSerializer(serializers.ModelSerializer):
    display_status = serializers.SerializerMethodField()
    effective_daily_rate = serializers.SerializerMethodField()
    current_rental = serializers.SerializerMethodField()

    class Meta:
        model = ToolUnit
        fields = ["id", "code", "kind", "name", "status", "display_status", "condition_notes", "daily_rate",
                  "effective_daily_rate", "replacement_value", "is_active", "current_rental"]
        read_only_fields = ["status"]

    def _open(self, obj):
        rentals = getattr(obj, "open_rentals", None)
        if rentals is None:
            rentals = list(obj.rentals.filter(status__in=("open", "unreachable")).select_related("farmer__village"))
        return rentals[0] if rentals else None

    def get_display_status(self, obj):
        return services.unit_display_status(obj, self._open(obj))

    def get_effective_daily_rate(self, obj):
        try:
            return services.default_daily_rate(obj)
        except Exception:
            return None

    def get_current_rental(self, obj):
        r = self._open(obj)
        if not r:
            return None
        return {"id": r.id, "farmer_id": r.farmer_id, "farmer_name": r.farmer.name, "farmer_phone": r.farmer.phone,
                "village": r.farmer.village.name, "status": r.status, "checkout_at": r.checkout_at,
                "expected_return_date": r.expected_return_date, "days_overdue": services.days_overdue(r)}


class ToolRentalSerializer(serializers.ModelSerializer):
    tool_code = serializers.CharField(source="tool.code", read_only=True)
    tool_name = serializers.CharField(source="tool.name", read_only=True)
    tool_kind = serializers.CharField(source="tool.kind", read_only=True)
    farmer_name = serializers.CharField(source="farmer.name", read_only=True)
    farmer_phone = serializers.CharField(source="farmer.phone", read_only=True)
    village = serializers.CharField(source="farmer.village.name", read_only=True)
    days_overdue = serializers.SerializerMethodField()
    review_suggested = serializers.SerializerMethodField()
    photos = PhotoSerializer(many=True, read_only=True)

    class Meta:
        model = ToolRental
        fields = ["id", "tool", "tool_code", "tool_name", "tool_kind", "farmer", "farmer_name", "farmer_phone", "village",
                  "status", "checkout_at", "expected_return_date", "days_overdue", "review_suggested", "daily_rate",
                  "deposit_amount", "deposit_collected", "deposit_method", "initial_condition", "initial_notes",
                  "actual_return_at", "return_condition", "return_notes", "damage_description", "damage_amount",
                  "settled_at", "settlement", "balance_due", "unreachable_note", "photos"]

    def get_days_overdue(self, obj):
        return services.days_overdue(obj)

    def get_review_suggested(self, obj):
        return obj.status in ("open", "unreachable") and services.days_overdue(obj) >= ToolPolicy.get().unreachable_review_days

    def to_representation(self, instance):
        data = super().to_representation(instance)
        if not is_manager(self.context.get("request")):
            for f in MONEY_FIELDS:
                data.pop(f, None)
        return data


class CheckoutSerializer(serializers.Serializer):
    tool = serializers.PrimaryKeyRelatedField(queryset=ToolUnit.objects.filter(is_active=True))
    farmer = serializers.PrimaryKeyRelatedField(queryset=__import__("farmers.models", fromlist=["Farmer"]).Farmer.objects.filter(is_active=True))
    expected_return_date = serializers.DateField()
    deposit_collected = serializers.BooleanField(default=False)
    deposit_method = serializers.ChoiceField(choices=["cash", "upi"], required=False, allow_blank=True, default="")
    deposit_amount = serializers.DecimalField(max_digits=10, decimal_places=2, required=False, min_value=0)
    initial_condition = serializers.ChoiceField(choices=ToolRental.Condition.choices, default="good")
    initial_notes = serializers.CharField(required=False, allow_blank=True, default="", max_length=500)


class ReturnSerializer(serializers.Serializer):
    return_condition = serializers.ChoiceField(choices=ToolRental.Condition.choices)
    return_notes = serializers.CharField(required=False, allow_blank=True, default="", max_length=500)
    damage_description = serializers.CharField(required=False, allow_blank=True, default="", max_length=500)
    returned_at = serializers.DateTimeField(required=False)
    damage_amount = serializers.DecimalField(max_digits=10, decimal_places=2, required=False, min_value=0)
    settle_now = serializers.BooleanField(default=False)
    refund_method = serializers.ChoiceField(choices=["cash", "upi"], default="cash")

    def validate(self, attrs):
        if attrs["return_condition"] == "damaged" and not attrs.get("damage_description"):
            raise serializers.ValidationError({"damage_description": "Describe the damage."})
        return attrs


class SettleSerializer(serializers.Serializer):
    damage_amount = serializers.DecimalField(max_digits=10, decimal_places=2, default=0, min_value=0)
    damage_description = serializers.CharField(required=False, allow_blank=True, max_length=500)
    refund_method = serializers.ChoiceField(choices=["cash", "upi"], default="cash")


class PaymentInSerializer(serializers.Serializer):
    amount = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("0.01"))
    method = serializers.ChoiceField(choices=["cash", "upi"])
    reference = serializers.CharField(required=False, allow_blank=True, default="", max_length=60)


class NoteSerializer(serializers.Serializer):
    note = serializers.CharField(required=False, allow_blank=True, default="", max_length=500)
    loss_amount = serializers.DecimalField(max_digits=10, decimal_places=2, required=False, default=0, min_value=0)
