from django.contrib import admin

from .models import AlertState


@admin.register(AlertState)
class AlertStateAdmin(admin.ModelAdmin):
    list_display = ("key", "status", "by", "at", "snoozed_until", "cleared_at", "last_seen_at")
    list_filter = ("status", "alert_type")
    search_fields = ("key", "title")
