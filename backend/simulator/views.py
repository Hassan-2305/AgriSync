"""Thin API: catalogue, run, history, delete one, reset. Manager only. Every payload is labelled SIMULATED."""
from rest_framework import mixins, status, viewsets
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsManager

from . import core, registry
from .models import SimulationRun

BANNER = "SIMULATED DATA - your live records are untouched"


def run_summary(run):
    return {"id": run.id, "simulated": True, "scenario": run.scenario, "title": run.title, "status": run.status, "params": run.params, "seed": run.seed,
            "started_at": run.started_at, "finished_at": run.finished_at, "duration_ms": run.duration_ms,
            "created_by": run.created_by.get_username() if run.created_by_id else None, "error": run.error,
            "headline": (run.narrative or [None])[0], "isolation_identical": (run.isolation or {}).get("identical")}


def run_detail(run):
    return {**run_summary(run), "banner": BANNER, "result": run.result, "timeline": run.timeline, "metrics_before": run.metrics_before,
            "metrics_after": run.metrics_after, "narrative": run.narrative, "assumptions": run.assumptions, "isolation": run.isolation}


class ScenarioListView(APIView):
    permission_classes = [IsManager]

    def get(self, request):
        registry.ensure_loaded()
        return Response({"simulated": True, "banner": BANNER, "scenarios": registry.catalogue(), "runs": SimulationRun.objects.count(),
                         "isolation": "Each run executes the real engines inside a database transaction that is always rolled back; only the stored result survives."})


class RunView(APIView):
    permission_classes = [IsManager]

    def post(self, request):
        registry.ensure_loaded()
        key = request.data.get("scenario")
        spec = registry.get(key)
        params = registry.clean_params(spec, request.data.get("params"))
        run = core.execute(spec, params, request.user)
        return Response(run_detail(run), status=status.HTTP_201_CREATED if run.status == SimulationRun.Status.COMPLETED else status.HTTP_200_OK)


class RunViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, mixins.DestroyModelMixin, viewsets.GenericViewSet):
    permission_classes = [IsManager]
    queryset = SimulationRun.objects.select_related("created_by")
    pagination_class = None
    filterset_fields = ["scenario", "status"]

    def list(self, request, *a, **kw):
        return Response([run_summary(r) for r in self.filter_queryset(self.get_queryset())[:60]])

    def retrieve(self, request, *a, **kw):
        return Response(run_detail(self.get_object()))


class ResetView(APIView):
    """Deletes every stored simulation run. Live data is never involved (simulations never wrote any)."""
    permission_classes = [IsManager]

    def post(self, request):
        n, _ = SimulationRun.objects.all().delete()
        return Response({"deleted": n, "message": "All stored simulation runs were deleted. Live records were not touched."})
