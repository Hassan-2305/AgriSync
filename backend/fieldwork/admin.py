from django.contrib import admin

from .models import FuelLog, JobDowntime, JobExecution, JobPhoto, SyncOperation


class DowntimeInline(admin.TabularInline):
    model = JobDowntime
    extra = 0


@admin.register(JobExecution)
class JobExecutionAdmin(admin.ModelAdmin):
    list_display = ("booking", "operator", "status", "start_at", "end_at", "actual_acres", "billable_hours", "approved_hours")
    list_filter = ("status", "needs_review")
    inlines = [DowntimeInline]


admin.site.register(FuelLog)
admin.site.register(JobPhoto)
admin.site.register(SyncOperation)
