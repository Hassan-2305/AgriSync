"""Routes for this app, mounted under /api/v1/ by config/api_urls.py."""
from django.urls import path
from rest_framework.routers import DefaultRouter

from .views import GlobalSearchView

router = DefaultRouter()
extra = [path("search/", GlobalSearchView.as_view(), name="global-search")]
