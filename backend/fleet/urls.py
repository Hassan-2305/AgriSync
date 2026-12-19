"""Routes for this app, mounted under /api/v1/ by config/api_urls.py."""
from django.urls import path
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register("fleet/work-orders", views.MaintenanceOrderViewSet, basename="fleet-work-order")
router.register("fleet/spare-parts", views.SparePartViewSet, basename="fleet-spare-part")
router.register("fleet/stock-movements", views.StockMovementViewSet, basename="fleet-stock-movement")
router.register("fleet/incidents", views.IncidentViewSet, basename="fleet-incident")
router.register("fleet/recovery-proposals", views.RecoveryProposalViewSet, basename="fleet-recovery-proposal")
extra = [
    path("fleet/health/", views.FleetHealthView.as_view(), name="fleet-health"),
    path("fleet/timeline/", views.TimelineView.as_view(), name="fleet-timeline"),
]
