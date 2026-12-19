from django.contrib import admin

from .models import BreakdownIncident, MaintenanceOrder, MaintenanceOrderPart, RecoveryItem, RecoveryProposal, SparePart, StockMovement


class PartLine(admin.TabularInline):
    model = MaintenanceOrderPart
    extra = 0


@admin.register(MaintenanceOrder)
class OrderAdmin(admin.ModelAdmin):
    list_display = ("id", "equipment", "kind", "status", "priority", "opened_at")
    list_filter = ("kind", "status")
    inlines = [PartLine]


admin.site.register(SparePart)
admin.site.register(StockMovement)
admin.site.register(BreakdownIncident)
admin.site.register(RecoveryProposal)
admin.site.register(RecoveryItem)
