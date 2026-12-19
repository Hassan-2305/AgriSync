from rest_framework import serializers

from .models import Invoice, Payment


class PaymentSerializer(serializers.ModelSerializer):
    class Meta:
        model = Payment
        fields = ["id", "invoice", "amount", "method", "paid_at", "reference"]
        read_only_fields = ["id", "invoice"]
        extra_kwargs = {"paid_at": {"required": False}}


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

    class Meta:
        model = Invoice
        fields = [
            "id", "reference", "booking", "booking_reference", "farmer", "farmer_name", "village_name",
            "service_name", "billing_unit", "quantity", "rate", "total_amount", "amount_paid", "outstanding",
            "status", "created_at", "payments",
        ]
