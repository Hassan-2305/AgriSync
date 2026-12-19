"""Scheduling v2 routes (mounted next to the original ones in config/api_urls.py)."""
from django.urls import path
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register("scheduling/leaves", views.OperatorLeaveViewSet, basename="operator-leave")

extra = [
    path("scheduling/config/", views.SchedulingConfigView.as_view(), name="scheduling-config"),
    path("scheduling/preview/", views.PreviewView.as_view(), name="scheduling-preview"),
    path("scheduling/apply/", views.ApplyView.as_view(), name="scheduling-apply"),
    path("scheduling/validate-move/", views.ValidateMoveView.as_view(), name="scheduling-validate-move"),
    path("scheduling/reschedule/", views.RescheduleView.as_view(), name="scheduling-reschedule"),
    path("scheduling/board/", views.BoardView.as_view(), name="scheduling-board"),
    path("scheduling/autopilot/", views.AutopilotView.as_view(), name="scheduling-autopilot"),
]
