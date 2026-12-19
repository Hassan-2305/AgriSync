from django.contrib import admin

from .models import Booking, Service


@admin.register(Service)
class ServiceAdmin(admin.ModelAdmin):
    """Edit prices here (or on the app's Settings page). Existing bookings keep the rate they were booked at."""

    list_display = ("name", "billing_unit", "unit_price", "required_categories", "operator_skill", "acres_per_hour", "is_active")
    list_filter = ("billing_unit", "is_active")


@admin.register(Booking)
class BookingAdmin(admin.ModelAdmin):
    list_display = ("reference", "farmer", "service", "requested_date", "status", "quantity", "estimated_amount", "scheduled_start")
    list_filter = ("status", "service", "requested_date")
    search_fields = ("reference", "farmer__name", "farmer__phone")
    date_hierarchy = "requested_date"
    # Status & money are read-only: change them through the API actions so reservations and invoices stay consistent.
    readonly_fields = (
        "reference", "status", "agreed_rate", "estimated_amount", "estimated_duration_hours",
        "scheduled_start", "scheduled_end", "started_at", "completed_at", "actual_quantity", "actual_start",
        "actual_end", "created_at",
    )

    def has_delete_permission(self, request, obj=None):
        return False  # bookings are cancelled, never deleted
