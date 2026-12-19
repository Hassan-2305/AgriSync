"""Routes for the weather app, mounted under /api/v1/ by config/api_urls.py."""
from django.urls import path
from rest_framework.routers import DefaultRouter

from weather import views

router = DefaultRouter()
router.register("weather/rules", views.WeatherRuleViewSet, basename="weather-rule")
router.register("weather/readiness", views.FieldReadinessViewSet, basename="weather-readiness")
router.register("weather/simulations", views.WeatherSimulationViewSet, basename="weather-simulation")
extra = [
    path("weather/board/", views.WeatherBoardView.as_view(), name="weather-board"),
    path("weather/villages/<int:pk>/", views.VillageWeatherView.as_view(), name="weather-village"),
    path("weather/affected-bookings/", views.AffectedBookingsView.as_view(), name="weather-affected"),
    path("weather/settings/", views.WeatherSettingView.as_view(), name="weather-settings"),
]
