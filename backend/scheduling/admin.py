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
