from django.contrib import admin

from .models import SimulationRun


@admin.register(SimulationRun)
class SimulationRunAdmin(admin.ModelAdmin):
    list_display = ("id", "scenario", "status", "seed", "started_at", "duration_ms", "created_by")
    list_filter = ("scenario", "status")
    readonly_fields = [f.name for f in SimulationRun._meta.fields]
