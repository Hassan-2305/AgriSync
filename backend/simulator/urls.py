"""Routes for this app, mounted under /api/v1/ by config/api_urls.py."""
from django.urls import path
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register("simulator/runs", views.RunViewSet, basename="simulator-run")
extra = [
    path("simulator/scenarios/", views.ScenarioListView.as_view(), name="simulator-scenarios"),
    path("simulator/run/", views.RunView.as_view(), name="simulator-run-create"),
    path("simulator/reset/", views.ResetView.as_view(), name="simulator-reset"),
]
