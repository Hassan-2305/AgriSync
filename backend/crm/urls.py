"""Routes for this app, mounted under /api/v1/ by config/api_urls.py. Register ViewSets on `router`, extra paths in `extra`."""
from django.urls import path
from rest_framework.routers import DefaultRouter

from . import views

router = DefaultRouter()
router.register("fields", views.FarmFieldViewSet, basename="field")
router.register("crop-records", views.CropRecordViewSet, basename="crop-record")
router.register("district-land-units", views.DistrictLandUnitViewSet, basename="district-land-unit")
router.register("requests", views.BookingRequestViewSet, basename="request")
router.register("farmer-groups", views.FarmerGroupViewSet, basename="farmer-group")

extra = [
    path("farmers/<int:pk>/profile/", views.FarmerProfileView.as_view(), name="farmer-profile"),
    path("bookings/<int:booking_id>/confirmation-message/", views.ConfirmationMessageView.as_view(), name="confirmation-message"),
]
