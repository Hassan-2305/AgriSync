"""Routes for this app, mounted under /api/v1/ by config/api_urls.py."""
from django.urls import path
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
extra = [
    path("analytics/profitability/", views.ProfitabilityView.as_view(), name="analytics-profitability"),
    path("analytics/villages/", views.VillageReportView.as_view(), name="analytics-villages"),
    path("analytics/services/", views.ServiceReportView.as_view(), name="analytics-services"),
    path("analytics/crops/", views.CropReportView.as_view(), name="analytics-crops"),
    path("analytics/seasonal/", views.SeasonalReportView.as_view(), name="analytics-seasonal"),
    path("analytics/service-levels/", views.ServiceLevelView.as_view(), name="analytics-service-levels"),
    path("analytics/downtime/", views.DowntimeView.as_view(), name="analytics-downtime"),
    path("analytics/drilldown/", views.DrilldownView.as_view(), name="analytics-drilldown"),
    path("analytics/export/<slug:report>/", views.ExportView.as_view(), name="analytics-export"),
    path("actions/", views.ActionListView.as_view(), name="actions-list"),
    path("actions/summary/", views.ActionSummaryView.as_view(), name="actions-summary"),
    path("actions/acknowledge/", views.ActionAckView.as_view(), name="actions-ack"),
    path("actions/resolve/", views.ActionResolveView.as_view(), name="actions-resolve"),
    path("actions/snooze/", views.ActionSnoozeView.as_view(), name="actions-snooze"),
    path("actions/reopen/", views.ActionReopenView.as_view(), name="actions-reopen"),
]
