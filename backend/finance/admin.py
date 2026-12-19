from django.contrib import admin

from .models import Invoice, Payment


class PaymentInline(admin.TabularInline):
    model = Payment
    extra = 0
    can_delete = False
    readonly_fields = ("amount", "method", "paid_at", "reference")

    def has_add_permission(self, request, obj=None):
        return False  # payments go through finance.services.record_payment (keeps totals consistent)


@admin.register(Invoice)
class InvoiceAdmin(admin.ModelAdmin):
    list_display = ("reference", "farmer", "total_amount", "amount_paid", "outstanding", "status", "created_at")
    list_filter = ("status",)
    search_fields = ("reference", "farmer__name", "booking__reference")
    inlines = [PaymentInline]
    # Money fields are read-only here: editing them in admin would bypass the payment rules.
    readonly_fields = ("reference", "booking", "farmer", "total_amount", "amount_paid", "status", "created_at")

    def has_add_permission(self, request):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(Payment)
class PaymentAdmin(admin.ModelAdmin):
    list_display = ("invoice", "amount", "method", "paid_at", "reference")
    list_filter = ("method",)
    readonly_fields = ("invoice", "amount", "method", "paid_at", "reference")

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False
