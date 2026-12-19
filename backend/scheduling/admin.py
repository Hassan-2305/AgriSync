from django.contrib import admin

from .models import Reservation


@admin.register(Reservation)
class ReservationAdmin(admin.ModelAdmin):
    """Read-only on purpose: reservations must be created through the scheduler so every check runs."""

    list_display = ("id", "booking", "equipment", "operator", "start", "end")
    list_filter = ("equipment__category", "equipment", "operator")
    search_fields = ("booking__reference",)
    date_hierarchy = "start"

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False  # cancel the booking instead - that releases the reservations properly


from .models import OperatorLeave, SchedulePlan, SchedulingConfig  # noqa: E402


@admin.register(OperatorLeave)
class OperatorLeaveAdmin(admin.ModelAdmin):
    list_display = ("operator", "start_date", "end_date", "reason")
    list_filter = ("operator",)


@admin.register(SchedulingConfig)
class SchedulingConfigAdmin(admin.ModelAdmin):
    """The one place to tune how Autopilot ranks options. Hard constraints are not configurable here."""

    def has_add_permission(self, request):
        return not SchedulingConfig.objects.exists()

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(SchedulePlan)
class SchedulePlanAdmin(admin.ModelAdmin):
    list_display = ("id", "status", "created_at", "created_by", "applied_at")
    readonly_fields = ("items", "summary", "result", "config_snapshot")
