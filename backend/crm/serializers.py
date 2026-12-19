from decimal import Decimal

from rest_framework import serializers

from bookings.models import Service
from farmers.models import Farmer, LandUnit, Village

from . import services
from .models import (
    BookingRequest, DistrictLandUnit, FarmField, FarmerGroup, FieldCropRecord, GroupMembership, GroupRate, RequestEvent,
)


class CropRecordSerializer(serializers.ModelSerializer):
    class Meta:
        model = FieldCropRecord
        fields = ["id", "field", "crop", "season", "year", "notes"]

    def validate_year(self, value):
        if not 1990 <= value <= 2100:
            raise serializers.ValidationError("Enter a realistic year.")
        return value


class FarmFieldSerializer(serializers.ModelSerializer):
    farmer_name = serializers.CharField(source="farmer.name", read_only=True)
    village_name = serializers.CharField(source="village.name", read_only=True)
    original_unit_code = serializers.CharField(source="original_unit.code", read_only=True)
    crop_history = CropRecordSerializer(many=True, read_only=True)
    village = serializers.PrimaryKeyRelatedField(queryset=Village.objects.all(), required=False)
    original_unit = serializers.PrimaryKeyRelatedField(queryset=LandUnit.objects.all(), required=False)

    class Meta:
        model = FarmField
        fields = [
            "id", "farmer", "farmer_name", "name", "village", "village_name", "crop", "original_area", "original_unit",
            "original_unit_code", "conversion_factor_used", "declared_acres", "geometry", "mapped_acres", "latitude",
            "longitude", "notes", "is_active", "created_at", "crop_history",
        ]
        read_only_fields = ["conversion_factor_used", "declared_acres", "mapped_acres", "created_at"]

    def validate_original_area(self, value):
        if value <= 0:
            raise serializers.ValidationError("Area must be greater than zero.")
        return value

    def validate_geometry(self, value):
        if value in (None, {}):
            return None
        if not isinstance(value, dict) or "type" not in value:
            raise serializers.ValidationError("Geometry must be a GeoJSON object.")
        return value

    def _apply_snapshot(self, data, instance=None):
        farmer = data.get("farmer") or instance.farmer
        village = data.get("village") or (instance.village if instance else farmer.village)
        unit = data.get("original_unit") or (instance.original_unit if instance else farmer.land_unit)
        area = data.get("original_area", instance.original_area if instance else None)
        data["village"], data["original_unit"] = village, unit
        # The snapshot is rewritten only when the size inputs change; a later LandUnit edit never touches stored fields.
        if instance is None or any(k in data and data[k] != getattr(instance, k) for k in ("original_area", "original_unit", "village")):
            data["conversion_factor_used"], data["declared_acres"] = services.snapshot_field_area(area=area, unit=unit, village=village)
        return data

    def create(self, validated):
        return super().create(self._apply_snapshot(validated))

    def update(self, instance, validated):
        return super().update(instance, self._apply_snapshot(validated, instance))


class DistrictLandUnitSerializer(serializers.ModelSerializer):
    unit_code = serializers.CharField(source="unit.code", read_only=True)

    class Meta:
        model = DistrictLandUnit
        fields = ["id", "district", "unit", "unit_code", "acres_per_unit"]

    def validate_acres_per_unit(self, value):
        if value <= 0:
            raise serializers.ValidationError("Must be greater than zero.")
        return value


class GroupRateSerializer(serializers.ModelSerializer):
    service_name = serializers.CharField(source="service.name", read_only=True)
    standard_price = serializers.DecimalField(source="service.unit_price", max_digits=10, decimal_places=2, read_only=True)

    class Meta:
        model = GroupRate
        fields = ["id", "group", "service", "service_name", "standard_price", "unit_price", "valid_from", "valid_to", "note"]
        read_only_fields = ["group"]

    def validate(self, attrs):
        if attrs.get("valid_to") and attrs["valid_to"] < attrs["valid_from"]:
            raise serializers.ValidationError("'Valid to' cannot be before 'valid from'.")
        if attrs["unit_price"] <= 0:
            raise serializers.ValidationError("Price must be greater than zero.")
        return attrs


class FarmerGroupSerializer(serializers.ModelSerializer):
    village_name = serializers.CharField(source="village.name", read_only=True)
    representative_name = serializers.CharField(source="representative.name", read_only=True, default=None)
    member_count = serializers.IntegerField(read_only=True)
    members = serializers.SerializerMethodField()
    rates = GroupRateSerializer(many=True, read_only=True)

    class Meta:
        model = FarmerGroup
        fields = ["id", "name", "village", "village_name", "representative", "representative_name", "notes", "is_active",
                  "created_at", "member_count", "members", "rates"]
        read_only_fields = ["created_at"]

    def get_members(self, group) -> list:
        return [{"id": m.farmer_id, "name": m.farmer.name, "phone": m.farmer.phone, "village_name": m.farmer.village.name}
                for m in group.memberships.all()]


class RequestEventSerializer(serializers.ModelSerializer):
    actor_name = serializers.CharField(source="actor.username", read_only=True, default=None)

    class Meta:
        model = RequestEvent
        fields = ["id", "kind", "from_status", "to_status", "message", "actor_name", "created_at"]


class BookingRequestSerializer(serializers.ModelSerializer):
    farmer_name = serializers.CharField(source="farmer.name", read_only=True, default=None)
    village_name = serializers.CharField(source="village.name", read_only=True, default=None)
    service_name = serializers.CharField(source="service.name", read_only=True, default=None)
    group_name = serializers.CharField(source="group.name", read_only=True, default=None)
    field_name = serializers.CharField(source="field.name", read_only=True, default=None)
    source_label = serializers.CharField(source="get_source_display", read_only=True)
    status_label = serializers.CharField(source="get_status_display", read_only=True)
    booking_reference = serializers.CharField(source="converted_booking.reference", read_only=True, default=None)
    created_by_name = serializers.CharField(source="created_by.username", read_only=True, default=None)
    events = RequestEventSerializer(many=True, read_only=True)

    class Meta:
        model = BookingRequest
        fields = [
            "id", "farmer", "farmer_name", "caller_name", "phone", "village", "village_name", "field", "field_name", "crop",
            "service", "service_name", "required_date", "quantity", "quantity_unit", "source", "source_label", "notes",
            "status", "status_label", "group", "group_name", "group_items", "created_by_name", "created_at", "updated_at",
            "converted_booking", "converted_booking_ids", "booking_reference", "events",
        ]
        read_only_fields = ["status", "converted_booking", "converted_booking_ids", "created_at", "updated_at"]

    def validate_phone(self, value):
        p = services.normalize_phone(value)
        if value and len(p) < 10:
            raise serializers.ValidationError("Enter a 10-digit phone number.")
        return p

    def validate_quantity(self, value):
        if value is not None and value <= 0:
            raise serializers.ValidationError("Quantity must be greater than zero.")
        return value

    def validate(self, attrs):
        inst = self.instance
        get = lambda k: attrs.get(k, getattr(inst, k, None) if inst else None)  # noqa: E731
        if not (get("phone") or get("caller_name") or get("farmer") or get("group")):
            raise serializers.ValidationError("Enter at least a phone number or a name so someone can call back.")
        if inst and inst.status == BookingRequest.Status.CONVERTED:
            raise serializers.ValidationError("A converted request is read-only.")
        group, items = get("group"), attrs.get("group_items")
        if items:
            if not group:
                raise serializers.ValidationError("Group items need a group.")
            members = set(group.memberships.values_list("farmer_id", flat=True))
            clean = []
            for it in items:
                try:
                    fid, qty = int(it["farmer"]), Decimal(str(it["quantity"]))
                except (KeyError, TypeError, ValueError, ArithmeticError):
                    raise serializers.ValidationError("Each group item needs a farmer id and a quantity.")
                if qty <= 0 or fid not in members:
                    raise serializers.ValidationError("Group items must be members of the group with a positive quantity.")
                clean.append({"farmer": fid, "quantity": str(qty)})
            attrs["group_items"] = clean
        return attrs

    def create(self, validated):
        return services.create_request(actor=self.context["request"].user, **validated)


class StatusSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=BookingRequest.Status.choices)
    note = serializers.CharField(required=False, allow_blank=True, default="", max_length=300)


class NoteSerializer(serializers.Serializer):
    note = serializers.CharField(max_length=300)


class ConvertSerializer(serializers.Serializer):
    service = serializers.PrimaryKeyRelatedField(queryset=Service.objects.all(), required=False)
    quantity = serializers.DecimalField(max_digits=8, decimal_places=2, min_value=Decimal("0.01"), required=False)
    requested_date = serializers.DateField(required=False)
    farmer = serializers.PrimaryKeyRelatedField(queryset=Farmer.objects.all(), required=False)
    field = serializers.PrimaryKeyRelatedField(queryset=FarmField.objects.all(), required=False)
    notes = serializers.CharField(required=False, allow_blank=True)


class GroupBookItemSerializer(serializers.Serializer):
    farmer = serializers.PrimaryKeyRelatedField(queryset=Farmer.objects.all())
    quantity = serializers.DecimalField(max_digits=8, decimal_places=2, min_value=Decimal("0.01"))
    field = serializers.PrimaryKeyRelatedField(queryset=FarmField.objects.all(), required=False, allow_null=True)


class GroupBookSerializer(serializers.Serializer):
    service = serializers.PrimaryKeyRelatedField(queryset=Service.objects.all())
    requested_date = serializers.DateField()
    needed_by = serializers.DateField(required=False, allow_null=True)
    notes = serializers.CharField(required=False, allow_blank=True, default="")
    items = GroupBookItemSerializer(many=True, allow_empty=False)
