from django.contrib import admin

from .models import Farmer, LandUnit, Village


@admin.register(Village)
class VillageAdmin(admin.ModelAdmin):
    list_display = ("name", "distance_km")
    search_fields = ("name",)


@admin.register(LandUnit)
class LandUnitAdmin(admin.ModelAdmin):
    list_display = ("code", "name", "acres_per_unit", "note")


@admin.register(Farmer)
class FarmerAdmin(admin.ModelAdmin):
    list_display = ("name", "phone", "village", "land_area", "land_unit", "area_acres", "is_active", "created_at")
    list_filter = ("village", "is_active", "land_unit")
    search_fields = ("name", "phone")
    readonly_fields = ("area_acres", "created_at")
