"""Finance routes, mounted under /api/v1/ by config/api_urls.py (invoices stay registered there)."""
from django.urls import path
from rest_framework.routers import DefaultRouter

from . import views_khata
from .views_assets import AssetViewSet, EmiViewSet, ObligationsView, SubsidyClaimViewSet
from .views_payroll import FinanceSettingView, OperatorEarningsView, PayPeriodViewSet

router = DefaultRouter()
router.register("finance/payroll/periods", PayPeriodViewSet, basename="pay-period")
router.register("finance/assets", AssetViewSet, basename="finance-asset")
router.register("finance/emis", EmiViewSet, basename="finance-emi")
router.register("finance/subsidy-claims", SubsidyClaimViewSet, basename="subsidy-claim")

extra = [
    path("finance/khata/", views_khata.KhataListView.as_view(), name="khata-list"),
    path("finance/khata/villages/", views_khata.KhataVillagesView.as_view(), name="khata-villages"),
    path("finance/khata/<int:farmer_id>/", views_khata.KhataDetailView.as_view(), name="khata-detail"),
    path("finance/khata/<int:farmer_id>/statement/", views_khata.KhataStatementView.as_view(), name="khata-statement"),
    path("finance/khata/<int:farmer_id>/reminder/", views_khata.KhataReminderView.as_view(), name="khata-reminder"),
    path("finance/khata/<int:farmer_id>/payments/", views_khata.KhataPaymentView.as_view(), name="khata-payments"),
    path("finance/payroll/operators/<int:operator_id>/earnings/", OperatorEarningsView.as_view(), name="operator-earnings"),
    path("finance/obligations/", ObligationsView.as_view(), name="finance-obligations"),
    path("finance/settings/", FinanceSettingView.as_view(), name="finance-settings"),
]
