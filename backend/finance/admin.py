from django.contrib import admin

from .models import (
    CreditNote, EmiPayment, EquipmentAsset, FinanceSetting, Invoice, InvoiceLine, PayPeriod, Payment, ReminderLog,
    SubsidyClaim, TaxConfig, WageEntry,
)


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
    readonly_fields = (
        "reference", "booking", "farmer", "total_amount", "amount_paid", "status", "created_at", "base_amount", "extra_charges",
        "discount_amount", "tax_rate", "tax_amount", "credited_amount", "tax_note", "due_date", "deferred_until_harvest", "expected_payment_date",
    )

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


class ReadOnlyAdmin(admin.ModelAdmin):
    """Ledger-type rows are written once through the services; admin only views them."""

    def has_add_permission(self, request):
        return False

    def has_change_permission(self, request, obj=None):
        return False

    def has_delete_permission(self, request, obj=None):
        return False


@admin.register(CreditNote)
class CreditNoteAdmin(ReadOnlyAdmin):
    list_display = ("reference", "invoice", "amount", "reason", "authorised_by", "created_at")


@admin.register(InvoiceLine)
class InvoiceLineAdmin(ReadOnlyAdmin):
    list_display = ("invoice", "kind", "description", "amount", "authorised_by", "created_at")


@admin.register(ReminderLog)
class ReminderLogAdmin(ReadOnlyAdmin):
    list_display = ("farmer", "language", "amount_outstanding", "created_by", "created_at")


@admin.register(FinanceSetting)
class FinanceSettingAdmin(admin.ModelAdmin):
    def has_add_permission(self, request):
        return not FinanceSetting.objects.exists()

    def has_delete_permission(self, request, obj=None):
        return False


admin.site.register(TaxConfig)
admin.site.register(PayPeriod)
admin.site.register(EquipmentAsset)
admin.site.register(EmiPayment)
admin.site.register(SubsidyClaim)


@admin.register(WageEntry)
class WageEntryAdmin(ReadOnlyAdmin):
    list_display = ("operator", "booking", "work_date", "approved_hours", "amount", "status")
    list_filter = ("status",)
