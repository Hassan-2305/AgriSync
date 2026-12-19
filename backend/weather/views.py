from django.shortcuts import get_object_or_404
from rest_framework import mixins, status, viewsets
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsManager, ManagerOrOperatorReadOnly
from farmers.models import Village
from weather import services
from weather.models import FieldReadiness, WeatherRule, WeatherSetting, WeatherSimulation
from weather.serializers import (FieldReadinessSerializer, WeatherRuleSerializer, WeatherSettingSerializer,
                                 WeatherSimulationSerializer)


class WeatherBoardView(APIView):
    """GET weather/board/?crop=soybean&refresh=1 -> every village's weather + sowing status."""
    permission_classes = [ManagerOrOperatorReadOnly]

    def get(self, request):
        crop = request.query_params.get("crop") or None
        force = request.query_params.get("refresh") == "1" and request.user.role == "manager"
        rows = services.board(crop, force=force)
        rule = services.get_rule(crop)
        any_sim = any(r["simulated"] for r in rows)
        return Response({"results": rows, "rule": WeatherRuleSerializer(rule).data if rule else None,
                         "setting": WeatherSettingSerializer(WeatherSetting.get()).data, "any_simulated": any_sim,
                         "source_note": "Weather data: Open-Meteo (open-meteo.com). Forecasts are estimates."})


class VillageWeatherView(APIView):
    permission_classes = [ManagerOrOperatorReadOnly]

    def get(self, request, pk):
        village = get_object_or_404(Village, pk=pk)
        weather = services.get_village_weather(village, allow_fetch=True)
        return Response(services.village_status(village, services.get_rule(request.query_params.get("crop") or None), weather))


class AffectedBookingsView(APIView):
    permission_classes = [ManagerOrOperatorReadOnly]

    def get(self, request):
        vid = request.query_params.get("village")
        return Response({"results": services.affected_bookings(int(vid) if vid and vid.isdigit() else None),
                         "note": "Recommendations only. A manager must approve any reschedule."})


class WeatherSettingView(APIView):
    permission_classes = [ManagerOrOperatorReadOnly]

    def get(self, request):
        return Response(WeatherSettingSerializer(WeatherSetting.get()).data)

    def patch(self, request):
        ser = WeatherSettingSerializer(WeatherSetting.get(), data=request.data, partial=True)
        ser.is_valid(raise_exception=True)
        ser.save()
        return Response(ser.data)


class WeatherRuleViewSet(viewsets.ModelViewSet):
    queryset = WeatherRule.objects.all()
    serializer_class = WeatherRuleSerializer
    permission_classes = [ManagerOrOperatorReadOnly]
    pagination_class = None


class FieldReadinessViewSet(mixins.CreateModelMixin, mixins.ListModelMixin, viewsets.GenericViewSet):
    queryset = FieldReadiness.objects.select_related("village", "confirmed_by", "field")
    serializer_class = FieldReadinessSerializer
    permission_classes = [ManagerOrOperatorReadOnly]

    def get_queryset(self):
        qs = super().get_queryset()
        v = self.request.query_params.get("village")
        return qs.filter(village_id=v) if v else qs

    def perform_create(self, serializer):
        serializer.save(confirmed_by=self.request.user)


class WeatherSimulationViewSet(viewsets.ModelViewSet):
    """Demo-only overrides. Every value derived from them is labelled 'simulated' by the API."""
    queryset = WeatherSimulation.objects.select_related("village")
    serializer_class = WeatherSimulationSerializer
    permission_classes = [ManagerOrOperatorReadOnly]
    pagination_class = None
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]

    def perform_create(self, serializer):
        # one active simulation per village keeps the demo unambiguous
        WeatherSimulation.objects.filter(village=serializer.validated_data["village"], is_active=True).update(is_active=False)
        serializer.save(created_by=self.request.user)
