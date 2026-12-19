"""Routes for this app, mounted under /api/v1/ by config/api_urls.py."""
from django.urls import path
from rest_framework.routers import DefaultRouter

from .views import ToolPolicyView, ToolRentalViewSet, ToolUnitViewSet

router = DefaultRouter()
router.register("tool-units", ToolUnitViewSet, basename="tool-unit")
router.register("tool-rentals", ToolRentalViewSet, basename="tool-rental")
extra = [path("tool-policy/", ToolPolicyView.as_view(), name="tool-policy")]
