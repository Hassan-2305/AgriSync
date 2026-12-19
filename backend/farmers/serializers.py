from decimal import Decimal

from django.db.models import Count, DecimalField, F, OuterRef, Subquery, Sum, Value
from django.db.models.functions import Coalesce
from rest_framework import serializers

from .models import Farmer, LandUnit, Village


class VillageSerializer(serializers.ModelSerializer):
    farmer_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = Village
        fields = ["id", "name", "distance_km", "farmer_count"]


class LandUnitSerializer(serializers.ModelSerializer):
    class Meta:
        model = LandUnit
        fields = ["id", "code", "name", "acres_per_unit", "note"]


class FarmerSerializer(serializers.ModelSerializer):
    village_name = serializers.CharField(source="village.name", read_only=True)
    land_unit_code = serializers.CharField(source="land_unit.code", read_only=True)
    booking_count = serializers.IntegerField(read_only=True)
    outstanding = serializers.DecimalField(max_digits=12, decimal_places=2, read_only=True)

    class Meta:
        model = Farmer
        fields = [
            "id", "name", "phone","email", "village", "village_name", "address",
            "land_area", "land_unit", "land_unit_code", "area_acres", "notes",
            "is_active", "created_at", "booking_count", "outstanding",
        ]
        read_only_fields = ["area_acres", "created_at"]

    def validate_phone(self, value):
        digits = "".join(ch for ch in value if ch.isdigit())
        if len(digits) < 10:
            raise serializers.ValidationError("Enter a valid phone number (at least 10 digits).")
        return digits[-10:] if len(digits) > 10 else digits

    def validate_land_area(self, value):
        if value < 0:
            raise serializers.ValidationError("Land area cannot be negative.")
        return value


def with_farmer_stats(queryset):
    """Annotate booking_count and outstanding dues (sum of total - paid) using correlated subqueries.
    Subqueries (not JOINs) so bookings x invoices never multiply each other."""
    from bookings.models import Booking
    from finance.models import Invoice

    money = DecimalField(max_digits=12, decimal_places=2)
    bookings = Booking.objects.filter(farmer=OuterRef("pk")).order_by().values("farmer").annotate(c=Count("id")).values("c")
    dues = (
        Invoice.objects.filter(farmer=OuterRef("pk")).order_by().values("farmer")
        .annotate(d=Sum(F("total_amount") - F("amount_paid"))).values("d")
    )
    return queryset.annotate(
        booking_count=Coalesce(Subquery(bookings), 0),
        outstanding=Coalesce(Subquery(dues, output_field=money), Value(Decimal("0")), output_field=money),
    )
