"""All /api/v1/ routes in one place so you can see the whole API surface at a glance."""
from django.urls import include, path
from rest_framework.routers import DefaultRouter

from accounts.views import LoginView, MeView, RefreshView
from bookings.views import BookingViewSet, ServiceViewSet
from bookings.views_followups import FollowUpViewSet
from dashboard.views import DashboardView
from equipment.views import EquipmentViewSet, OperatorViewSet
from farmers.views import FarmerViewSet, LandUnitViewSet, VillageViewSet
from finance.views import InvoiceViewSet
from scheduling.views import AutoAllocateView, ReservationViewSet
from crm import urls as crm_urls
from scheduling import urls as scheduling_urls
from finance import urls as finance_urls
from weather import urls as weather_urls
from fieldwork import urls as fieldwork_urls
from fleet import urls as fleet_urls
from toolrental import urls as toolrental_urls
from analytics import urls as analytics_urls
from simulator import urls as simulator_urls
from geo import urls as geo_urls
from search import urls as search_urls

router = DefaultRouter()
router.register("villages", VillageViewSet)
router.register("land-units", LandUnitViewSet)
router.register("farmers", FarmerViewSet)
router.register("equipment", EquipmentViewSet)
router.register("operators", OperatorViewSet)
router.register("services", ServiceViewSet)
router.register("bookings", BookingViewSet)
router.register("followups", FollowUpViewSet)
router.register("invoices", InvoiceViewSet)
router.register("scheduling/reservations", ReservationViewSet, basename="reservation")

urlpatterns = [
    # Feature apps: each owns its own urls.py (a `router` plus an `extra` list of paths).
    path("", include(scheduling_urls.router.urls)), *scheduling_urls.extra,
    path("", include(crm_urls.router.urls)), *crm_urls.extra,
    path("", include(finance_urls.router.urls)), *finance_urls.extra,
    path("", include(weather_urls.router.urls)), *weather_urls.extra,
    path("", include(fieldwork_urls.router.urls)), *fieldwork_urls.extra,
    path("", include(fleet_urls.router.urls)), *fleet_urls.extra,
    path("", include(toolrental_urls.router.urls)), *toolrental_urls.extra,
    path("", include(analytics_urls.router.urls)), *analytics_urls.extra,
    path("", include(simulator_urls.router.urls)), *simulator_urls.extra,
    path("", include(geo_urls.router.urls)), *geo_urls.extra,
    path("", include(search_urls.router.urls)), *search_urls.extra,
    path("auth/login/", LoginView.as_view(), name="auth-login"),
    path("auth/refresh/", RefreshView.as_view(), name="auth-refresh"),
    path("auth/me/", MeView.as_view(), name="auth-me"),
    path("dashboard/", DashboardView.as_view(), name="dashboard"),
    path("scheduling/auto-allocate/", AutoAllocateView.as_view(), name="auto-allocate"),
    path("", include(router.urls)),
]
