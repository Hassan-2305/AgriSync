from django.contrib import admin

from weather import models


@admin.register(models.WeatherRule)
class WeatherRuleAdmin(admin.ModelAdmin):
    list_display = ("crop", "rainfall_threshold_mm", "accumulation_days", "is_active")


@admin.register(models.WeatherSetting)
class WeatherSettingAdmin(admin.ModelAdmin):
    list_display = ("restrictions_enabled", "heavy_rain_mm", "readiness_valid_days", "cache_ttl_minutes")


@admin.register(models.VillageWeather)
class VillageWeatherAdmin(admin.ModelAdmin):
    list_display = ("village", "fetched_at", "source", "current_temp_c")


@admin.register(models.FieldReadiness)
class FieldReadinessAdmin(admin.ModelAdmin):
    list_display = ("village", "crop", "status", "confirmed_by", "confirmed_at")


@admin.register(models.WeatherSimulation)
class WeatherSimulationAdmin(admin.ModelAdmin):
    list_display = ("village", "label", "accumulated_mm", "is_active", "created_at")
