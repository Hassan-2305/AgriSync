from django.db import IntegrityError
from rest_framework import mixins, status as http, viewsets
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsManager, ManagerOrOperatorReadOnly
from config.exceptions import BusinessError
from equipment.models import Equipment

from . import recovery, services
from .models import BreakdownIncident, MaintenanceOrder, RecoveryProposal, SparePart, StockMovement
from .serializers import (
    BreakdownIncidentSerializer, MaintenanceOrderSerializer, RecoveryProposalSerializer, ReportBreakdownSerializer,
    SparePartSerializer, StockMovementSerializer,
)


def _int(data, key, minimum=1):
    try:
        value = int(data.get(key))
    except (TypeError, ValueError):
        raise BusinessError(f"{key} must be a whole number.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    if value < minimum:
        raise BusinessError(f"{key} must be at least {minimum}.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
    return value


class SparePartViewSet(viewsets.ModelViewSet):
    permission_classes = [IsManager]
    queryset = SparePart.objects.prefetch_related("compatible_equipment")
    serializer_class = SparePartSerializer
    search_fields = ["name", "sku", "supplier"]
    filterset_fields = ["supplier"]
    pagination_class = None

    def get_queryset(self):
        qs = super().get_queryset()
        if self.request.query_params.get("low") in ("1", "true"):
            qs = services.low_stock_parts().prefetch_related("compatible_equipment")
        if eq := self.request.query_params.get("equipment"):
            qs = qs.filter(compatible_equipment__id=eq)
        return qs

    @action(detail=False, methods=["get"], url_path="low-stock")
    def low_stock(self, request):
        return Response(self.get_serializer(services.low_stock_parts().prefetch_related("compatible_equipment"), many=True).data)

    @action(detail=True, methods=["post"], url_path="add-stock")
    def add_stock(self, request, pk=None):
        services.add_stock(self.get_object().pk, _int(request.data, "quantity"), request.user, request.data.get("note", ""))
        return Response(self.get_serializer(self.get_object()).data)

    @action(detail=True, methods=["post"])
    def consume(self, request, pk=None):
        order = None
        if request.data.get("work_order"):
            order = MaintenanceOrder.objects.filter(pk=request.data["work_order"]).first()
        services.consume_part(self.get_object().pk, _int(request.data, "quantity"), request.user, order, request.data.get("note", ""))
        return Response(self.get_serializer(self.get_object()).data)

    @action(detail=True, methods=["post"])
    def adjust(self, request, pk=None):
        services.adjust_stock(self.get_object().pk, _int(request.data, "new_count", 0), request.user, request.data.get("note", ""))
        return Response(self.get_serializer(self.get_object()).data)


class StockMovementViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    permission_classes = [IsManager]
    queryset = StockMovement.objects.select_related("part", "by", "work_order")
    serializer_class = StockMovementSerializer
    filterset_fields = ["part", "kind", "work_order"]


class MaintenanceOrderViewSet(viewsets.ModelViewSet):
    permission_classes = [IsManager]
    queryset = MaintenanceOrder.objects.select_related("equipment", "incident").prefetch_related("parts__part")
    serializer_class = MaintenanceOrderSerializer
    filterset_fields = ["status", "kind", "equipment", "priority"]
    search_fields = ["issue", "equipment__code", "assigned_mechanic"]
    pagination_class = None
    http_method_names = ["get", "post", "patch", "head", "options"]

    @action(detail=True, methods=["post"], url_path="start-repair")
    def start_repair(self, request, pk=None):
        order, short = services.start_repair(self.get_object())
        data = self.get_serializer(order).data
        return Response({"order": data, "blocked": bool(short), "shortages": short})

    @action(detail=True, methods=["post"])
    def complete(self, request, pk=None):
        order = services.complete_order(
            self.get_object(), by=request.user, actual_cost=request.data.get("actual_cost"),
            resolution_notes=request.data.get("resolution_notes", ""), resets_service=request.data.get("resets_service"))
        return Response(self.get_serializer(order).data)

    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        return Response(self.get_serializer(services.cancel_order(self.get_object())).data)


class IncidentViewSet(mixins.CreateModelMixin, mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """Operators may report (POST) and see only their own reports; everything else is manager-only."""

    permission_classes = [ManagerOrOperatorReadOnly]
    operator_actions = ("create",)
    queryset = BreakdownIncident.objects.select_related("equipment", "reported_by", "order")
    serializer_class = BreakdownIncidentSerializer
    filterset_fields = ["status", "equipment", "severity"]
    pagination_class = None

    def get_queryset(self):
        qs = super().get_queryset()
        if not self.request.user.is_manager:
            qs = qs.filter(reported_by=self.request.user)
        if self.request.query_params.get("open") in ("1", "true"):
            qs = qs.exclude(status="resolved")
        return qs

    def create(self, request, *args, **kwargs):
        ser = ReportBreakdownSerializer(data=request.data)
        ser.is_valid(raise_exception=True)
        d = ser.validated_data
        equipment = Equipment.objects.filter(pk=d["equipment"]).first()
        if equipment is None:
            raise BusinessError("Machine not found.", code="not_found", status_code=http.HTTP_404_NOT_FOUND)
        if not request.user.is_manager and not services.operator_can_report(request.user, equipment):
            raise BusinessError("You can only report a breakdown on a machine that is on one of your own jobs.",
                                code="forbidden", status_code=http.HTTP_403_FORBIDDEN)
        try:
            result = services.report_breakdown(
                equipment.id, request.user, d["description"], d["severity"], d.get("latitude"), d.get("longitude"),
                d.get("photo"), d.get("booking"), d.get("location_text", ""))
        except IntegrityError:
            raise BusinessError("This machine already has an open breakdown.", code="conflict")
        proposal = None
        if result.created:
            try:  # a proposal is read-only with respect to bookings, so it is safe to prepare one straight away
                proposal = recovery.build_proposal(result.incident, request.user)
            except Exception:  # noqa: BLE001 - never lose the report because the planner failed
                import logging
                logging.getLogger(__name__).exception("Recovery proposal failed for %s", result.incident.pk)
        ctx = {"request": request}
        body = BreakdownIncidentSerializer(result.incident, context=ctx).data
        return Response({"incident": body, "created": result.created,
                         "affected_count": len(result.affected), "proposal_id": proposal.id if proposal else None},
                        status=http.HTTP_201_CREATED if result.created else http.HTTP_200_OK)

    def _manager_only(self):
        if not self.request.user.is_manager:
            raise BusinessError("Managers only.", code="forbidden", status_code=http.HTTP_403_FORBIDDEN)

    @action(detail=True, methods=["get", "post"], url_path="recovery-proposal")
    def recovery_proposal(self, request, pk=None):
        """GET the latest proposal; POST builds a fresh one (optional body: {"done_quantities": {booking_id: qty}})."""
        self._manager_only()
        incident = self.get_object()
        if request.method == "POST":
            if not incident.is_open:
                raise BusinessError("This breakdown is resolved.", code="invalid_transition")
            proposal = recovery.build_proposal(incident, request.user, request.data.get("done_quantities"))
            return Response(RecoveryProposalSerializer(proposal).data, status=http.HTTP_201_CREATED)
        proposal = incident.proposals.exclude(status="superseded").first()
        if not proposal:
            return Response({"detail": "No proposal yet."}, status=http.HTTP_404_NOT_FOUND)
        return Response(RecoveryProposalSerializer(proposal).data)

    @action(detail=True, methods=["post"], url_path="set-status")
    def set_status(self, request, pk=None):
        self._manager_only()
        incident = services.set_incident_status(self.get_object(), request.data.get("status"), request.data.get("mechanic_notes"))
        return Response(self.get_serializer(incident).data)

    @action(detail=True, methods=["post"])
    def resolve(self, request, pk=None):
        self._manager_only()
        incident = services.resolve_incident(self.get_object(), by=request.user, resolution_notes=request.data.get("resolution_notes", ""),
                                             actual_cost=request.data.get("actual_cost"))
        return Response(self.get_serializer(incident).data)


class RecoveryProposalViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    permission_classes = [IsManager]
    queryset = RecoveryProposal.objects.select_related("incident__equipment").prefetch_related("items__booking__farmer", "items__booking__service")
    serializer_class = RecoveryProposalSerializer
    filterset_fields = ["incident", "status"]
    pagination_class = None

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        proposal = recovery.approve_proposal(self.get_object(), by=request.user)
        return Response(self.get_serializer(RecoveryProposal.objects.get(pk=proposal.pk)).data)

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        return Response(self.get_serializer(recovery.reject_proposal(self.get_object())).data)


class FleetHealthView(APIView):
    """Everything the Fleet Health screen needs in one call (managers)."""

    permission_classes = [IsManager]

    def get(self, request):
        machines = [services.machine_health(e) for e in Equipment.objects.all()]
        order_rank = {"breakdown": 0, "under_repair": 1, "service_overdue": 2, "service_due": 3, "service_approaching": 4, "out_of_service": 5, "healthy": 6}
        machines.sort(key=lambda m: (order_rank[m["maintenance_status"]], m["hours_to_service"] if m["hours_to_service"] is not None else 1e9, m["code"]))
        counts = {}
        for m in machines:
            counts[m["maintenance_status"]] = counts.get(m["maintenance_status"], 0) + 1
        active = {}
        for o in MaintenanceOrder.objects.filter(status__in=MaintenanceOrder.ACTIVE).select_related("equipment"):
            active.setdefault(o.equipment_id, []).append({"id": o.id, "reference": o.reference, "kind": o.kind, "status": o.status})
        incidents = {i.equipment_id: i.id for i in BreakdownIncident.objects.exclude(status="resolved")}
        for m in machines:
            m["active_orders"] = active.get(m["id"], [])
            m["open_incident"] = incidents.get(m["id"])
        return Response({
            "counts": counts, "machines": machines, "banners": services.delay_banners(),
            "low_stock": services.low_stock_parts().count(),
            "open_incidents": BreakdownIncident.objects.exclude(status="resolved").count(),
            "open_orders": MaintenanceOrder.objects.filter(status__in=MaintenanceOrder.ACTIVE).count(),
        })


class TimelineView(APIView):
    """Maintenance history for one machine: work orders, breakdowns and service resets, newest first."""

    permission_classes = [IsManager]

    def get(self, request):
        try:
            eq = Equipment.objects.get(pk=request.query_params.get("equipment"))
        except (Equipment.DoesNotExist, ValueError, TypeError):
            raise BusinessError("Pass ?equipment=<id>.", code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)
        events = []
        for o in eq.work_orders.all():
            events.append({"at": o.opened_at, "type": "order_opened", "title": f"{o.reference} opened: {o.get_kind_display()}", "detail": o.issue, "status": o.status})
            if o.completed_at:
                events.append({"at": o.completed_at, "type": "order_completed", "title": f"{o.reference} completed",
                               "detail": o.resolution_notes, "cost": o.actual_cost})
        for i in eq.incidents.all():
            events.append({"at": i.reported_at, "type": "breakdown", "title": f"{i.reference} breakdown ({i.get_severity_display().lower()})", "detail": i.description})
        events.sort(key=lambda e: e["at"], reverse=True)
        return Response({"equipment": eq.id, "code": eq.code, "events": events})
