from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import ManagerOrOperatorReadOnly
from config.exceptions import BusinessError
from crm.models import FarmField
from geo import services


class MapOverviewView(APIView):
    permission_classes = [ManagerOrOperatorReadOnly]

    def get(self, request):
        try:
            days = int(request.query_params.get("days", 3))
        except ValueError:
            days = 3
        return Response(services.map_overview(days))


class FieldGeoView(APIView):
    """GET field detail with map data; PUT saves/replaces its boundary; DELETE removes the boundary (managers)."""
    permission_classes = [ManagerOrOperatorReadOnly]

    def get(self, request, pk):
        try:
            field = FarmField.objects.select_related("farmer", "village").get(pk=pk)
        except FarmField.DoesNotExist:
            raise BusinessError("Field not found.", code="not_found", status_code=404)
        return Response(services.field_payload(field, detail=True))

    def put(self, request, pk):
        geometry = request.data.get("geometry") if isinstance(request.data, dict) else None
        field = services.save_field_geometry(pk, geometry)
        field = FarmField.objects.select_related("farmer", "village").get(pk=field.pk)
        return Response(services.field_payload(field, detail=True))

    def delete(self, request, pk):
        services.clear_field_geometry(pk)
        return Response(status=status.HTTP_204_NO_CONTENT)


class FieldGeometryCheckView(APIView):
    """Validate a drawn polygon without saving it: returns acres or the plain-English error."""
    permission_classes = [ManagerOrOperatorReadOnly]

    def post(self, request):
        from geo import geometry as geom
        try:
            poly = geom.validate_polygon(request.data.get("geometry"))
        except geom.GeometryError as exc:
            raise BusinessError(str(exc), code="invalid_geometry", status_code=400)
        m2 = geom.polygon_area_m2(poly["coordinates"][0])
        return Response({"valid": True, "area_m2": round(m2, 1), "acres": round(geom.m2_to_acres(m2), 2),
                         "hectares": round(geom.m2_to_hectares(m2), 3), "disclaimer": geom.DISCLAIMER})
