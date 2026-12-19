from django.db.models import Count
from django_filters import rest_framework as filters
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response

from .models import Farmer, LandUnit, Village
from .serializers import FarmerSerializer, LandUnitSerializer, VillageSerializer, with_farmer_stats


class VillageViewSet(viewsets.ModelViewSet):
    queryset = Village.objects.annotate(farmer_count=Count("farmers")).order_by("name")
    serializer_class = VillageSerializer
    search_fields = ["name"]
    pagination_class = None


class LandUnitViewSet(viewsets.ModelViewSet):
    queryset = LandUnit.objects.all()
    serializer_class = LandUnitSerializer
    pagination_class = None


class FarmerFilter(filters.FilterSet):
    class Meta:
        model = Farmer
        fields = {"village": ["exact"], "is_active": ["exact"]}  # ?village=3&is_active=true


class FarmerViewSet(viewsets.ModelViewSet):
    """CRUD for farmers. DELETE deactivates (soft delete) so bookings and invoices keep their history."""

    queryset = with_farmer_stats(Farmer.objects.select_related("village", "land_unit"))
    serializer_class = FarmerSerializer
    filterset_class = FarmerFilter
    search_fields = ["name", "phone"]  # ?search=ramesh
    ordering_fields = ["name", "created_at", "area_acres", "outstanding", "booking_count"]

    def destroy(self, request, *args, **kwargs):
        farmer = self.get_object()
        farmer.is_active = False
        farmer.save(update_fields=["is_active"])
        return Response(self.get_serializer(farmer).data, status=status.HTTP_200_OK)

    @action(detail=True, methods=["post"])
    def reactivate(self, request, pk=None):
        farmer = self.get_object()
        farmer.is_active = True
        farmer.save(update_fields=["is_active"])
        return Response(self.get_serializer(farmer).data)
