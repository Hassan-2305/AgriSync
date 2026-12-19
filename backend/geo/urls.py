"""Routes for the geo app, mounted under /api/v1/ by config/api_urls.py."""
from django.urls import path
from rest_framework.routers import DefaultRouter

from geo import views

router = DefaultRouter()
extra = [
    path("geo/map-overview/", views.MapOverviewView.as_view(), name="geo-map-overview"),
    path("geo/fields/<int:pk>/", views.FieldGeoView.as_view(), name="geo-field"),
    path("geo/validate-geometry/", views.FieldGeometryCheckView.as_view(), name="geo-validate"),
]
