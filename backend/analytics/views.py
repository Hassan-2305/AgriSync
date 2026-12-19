from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsManager
from config.exceptions import BusinessError

from . import actions, exports
from . import intelligence as iq
from . import profitability as pf
from .models import AlertState
from .ranges import range_from_request


def _bad(message, code="validation_error"):
    return BusinessError(message, code=code, status_code=status.HTTP_400_BAD_REQUEST)


class _ReportView(APIView):
    permission_classes = [IsManager]  # every report carries money or customer data
    default_range = "month"

    def compute(self, request, rng):
        raise NotImplementedError

    @extend_schema(responses={200: dict})
    def get(self, request):
        return Response(self.compute(request, range_from_request(request, self.default_range)))


class ProfitabilityView(_ReportView):
    def compute(self, request, rng):
        cat = request.query_params.get("category")
        return pf.machine_profitability(rng, category=cat or None)


class VillageReportView(_ReportView):
    def compute(self, request, rng):
        return iq.village_report(rng)


class ServiceReportView(_ReportView):
    def compute(self, request, rng):
        return iq.service_report(rng)


class CropReportView(_ReportView):
    def compute(self, request, rng):
        return iq.crop_report(rng)


class SeasonalReportView(_ReportView):
    default_range = "last12"

    def compute(self, request, rng):
        return iq.seasonal_report(rng)


class ServiceLevelView(_ReportView):
    def compute(self, request, rng):
        return iq.service_level_report(rng)


class DowntimeView(_ReportView):
    def compute(self, request, rng):
        return iq.downtime_report(rng)


def _drill_params(request):
    dim, value = request.query_params.get("dimension"), request.query_params.get("value")
    if dim not in iq.DIMENSIONS or not value:
        raise _bad(f"dimension must be one of {', '.join(iq.DIMENSIONS)} and value is required.")
    if dim in ("village", "service") and not value.isdigit():
        raise _bad(f"value for {dim} must be an id.")
    if dim == "month":
        try:
            y, m = value.split("-")
            assert 1 <= int(m) <= 12 and len(y) == 4
        except (ValueError, AssertionError):
            raise _bad("value for month must look like 2026-11.")
    return {"dimension": dim, "value": value}


class DrilldownView(_ReportView):
    default_range = "last12"

    def compute(self, request, rng):
        p = _drill_params(request)
        return iq.drilldown(rng, p["dimension"], p["value"])


class ExportView(APIView):
    permission_classes = [IsManager]

    @extend_schema(responses={200: bytes})
    def get(self, request, report):
        rng = range_from_request(request, "last12" if report in ("seasonal", "bookings", "crops") else "month")
        params = {"category": request.query_params.get("category")}
        if report == "bookings":
            params.update(_drill_params(request))
        built = exports.build_table(report, rng, params)
        if built is None:
            raise BusinessError("Unknown report.", code="unknown_report", status_code=status.HTTP_404_NOT_FOUND)
        filename, headers, rows = built
        return exports.stream_csv(filename, headers, rows)


# ------------------------------------------------------------------ action centre
def _csv_param(request, name):
    raw = request.query_params.get(name)
    return [p for p in raw.split(",") if p] if raw else None


class ActionListView(APIView):
    """GET: live alerts (managers: all; operators: only operational alerts that involve them)."""

    @extend_schema(responses={200: dict})
    def get(self, request):
        sev, types = _csv_param(request, "severity"), _csv_param(request, "type")
        st = request.query_params.get("status", "active")
        if sev and any(s not in actions.SEVERITIES for s in sev):
            raise _bad("severity must be critical, high, medium or low.")
        if types and any(t not in actions.TYPES for t in types):
            raise _bad("Unknown alert type.")
        if st not in ("active", "all", "open", "acknowledged", "resolved", "snoozed"):
            raise _bad("status must be active, all, open, acknowledged, resolved or snoozed.")
        data = actions.list_alerts(request.user, severity=sev, types=types, status=st)
        data["types"] = [{"value": k, "label": v} for k, v in actions.TYPES.items()]
        return Response(data)


class ActionSummaryView(APIView):
    @extend_schema(responses={200: dict})
    def get(self, request):
        return Response(actions.summary(request.user))


class _ActionChange(APIView):
    permission_classes = [IsManager]
    new_status = None

    @extend_schema(request=dict, responses={200: dict})
    def post(self, request):
        key = (request.data.get("key") or "").strip()
        if not key:
            raise _bad("key is required.")
        return Response(actions.set_state(key, self.new_status, request.user, note=request.data.get("note", ""), hours=request.data.get("hours")))


class ActionAckView(_ActionChange):
    new_status = AlertState.Status.ACKNOWLEDGED


class ActionResolveView(_ActionChange):
    new_status = AlertState.Status.RESOLVED


class ActionSnoozeView(_ActionChange):
    new_status = AlertState.Status.SNOOZED


class ActionReopenView(_ActionChange):
    new_status = AlertState.Status.OPEN
