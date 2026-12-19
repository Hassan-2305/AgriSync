from rest_framework import serializers

from weather.models import FieldReadiness, WeatherRule, WeatherSetting, WeatherSimulation


class WeatherRuleSerializer(serializers.ModelSerializer):
    class Meta:
        model = WeatherRule
        fields = ["id", "crop", "accumulation_days", "rainfall_threshold_mm", "is_active", "notes"]


class WeatherSettingSerializer(serializers.ModelSerializer):
    class Meta:
        model = WeatherSetting
        fields = ["restrictions_enabled", "heavy_rain_mm", "readiness_valid_days", "cache_ttl_minutes", "forecast_days"]


class FieldReadinessSerializer(serializers.ModelSerializer):
    confirmed_by_name = serializers.CharField(source="confirmed_by.username", read_only=True, default=None)
    village_name = serializers.CharField(source="village.name", read_only=True)

    class Meta:
        model = FieldReadiness
        fields = ["id", "village", "village_name", "field", "crop", "status", "notes", "confirmed_by_name", "confirmed_at"]
        read_only_fields = ["confirmed_at"]

    def validate(self, attrs):
        field = attrs.get("field")
        if field and field.village_id != attrs["village"].id:
            raise serializers.ValidationError("That field is not in the selected village.")
        return attrs


class WeatherSimulationSerializer(serializers.ModelSerializer):
    village_name = serializers.CharField(source="village.name", read_only=True)
    simulated = serializers.SerializerMethodField()

    class Meta:
        model = WeatherSimulation
        fields = ["id", "village", "village_name", "label", "accumulated_mm", "heavy_rain_dates", "heavy_rain_mm",
                  "is_active", "created_at", "simulated"]
        read_only_fields = ["created_at", "simulated"]

    def get_simulated(self, obj):
        return True

    def validate(self, attrs):
        if attrs.get("accumulated_mm") is None and not attrs.get("heavy_rain_dates") and not self.instance:
            raise serializers.ValidationError("Set an accumulated rainfall value and/or at least one heavy-rain date.")
        dates = attrs.get("heavy_rain_dates") or []
        import datetime as dt
        for d in dates:
            try:
                dt.date.fromisoformat(str(d))
            except ValueError:
                raise serializers.ValidationError({"heavy_rain_dates": f"'{d}' is not a valid ISO date (YYYY-MM-DD)."})
        if attrs.get("accumulated_mm") is not None and attrs["accumulated_mm"] < 0:
            raise serializers.ValidationError({"accumulated_mm": "Rainfall cannot be negative."})
        return attrs
