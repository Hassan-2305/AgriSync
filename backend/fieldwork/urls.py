"""Routes for this app, mounted under /api/v1/ by config/api_urls.py."""
from django.urls import path
from rest_framework.routers import DefaultRouter

from .views import ExecutionViewSet, FuelLogViewSet, OperatorJobViewSet, SyncConflictViewSet, SyncView

router = DefaultRouter()
router.register("fuel-logs", FuelLogViewSet, basename="fuel-log")
router.register("fieldwork/jobs", OperatorJobViewSet, basename="fieldwork-job")
router.register("fieldwork/executions", ExecutionViewSet, basename="fieldwork-execution")
router.register("fieldwork/sync-conflicts", SyncConflictViewSet, basename="fieldwork-conflict")
extra = [path("fieldwork/sync/", SyncView.as_view(), name="fieldwork-sync")]
