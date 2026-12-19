"""All /api/v1/ routes in one place so you can see the whole API surface at a glance."""
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from accounts.views import LoginView, MeView, RefreshView
from bookings.views import BookingViewSet, ServiceViewSet
from dashboard.views import DashboardView
from equipment.views import EquipmentViewSet, OperatorViewSet
from farmers.views import FarmerViewSet, LandUnitViewSet, VillageViewSet
from finance.views import InvoiceViewSet
from scheduling.views import AutoAllocateView, ReservationViewSet

router = DefaultRouter()
router.register("villages", VillageViewSet)
router.register("land-units", LandUnitViewSet)
router.register("farmers", FarmerViewSet)
router.register("equipment", EquipmentViewSet)
router.register("operators", OperatorViewSet)
router.register("services", ServiceViewSet)
router.register("bookings", BookingViewSet)
router.register("invoices", InvoiceViewSet)
router.register("scheduling/reservations", ReservationViewSet, basename="reservation")

urlpatterns = [
    path("auth/login/", LoginView.as_view(), name="auth-login"),
    path("auth/refresh/", RefreshView.as_view(), name="auth-refresh"),
    path("auth/me/", MeView.as_view(), name="auth-me"),
    path("dashboard/", DashboardView.as_view(), name="dashboard"),
    path("scheduling/auto-allocate/", AutoAllocateView.as_view(), name="auto-allocate"),
    path("", include(router.urls)),
]
