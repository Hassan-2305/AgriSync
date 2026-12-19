from django.contrib import admin

from .models import Equipment, Operator


@admin.register(Equipment)
class EquipmentAdmin(admin.ModelAdmin):
    list_display = ("code", "name", "category", "status", "engine_hours", "next_service_hours")
    list_filter = ("category", "status")
    search_fields = ("code", "name", "brand_model")
    filter_horizontal = ("compatible_tractors",)


@admin.register(Operator)
class OperatorAdmin(admin.ModelAdmin):
    list_display = ("name", "phone", "skills", "is_active", "shift_start", "shift_end", "wage_rate")
    list_filter = ("is_active",)
    search_fields = ("name", "phone")
