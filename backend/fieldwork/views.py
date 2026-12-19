from datetime import timedelta
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import Prefetch
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import BasePermission
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsManager
from bookings.models import Booking
from config.exceptions import BusinessError
from equipment.models import Equipment

from . import operations, presenters, services
from .models import FuelLog, JobExecution, SyncOperation


class IsFieldOperator(BasePermission):
    """Operators with a linked Operator profile only. Managers use the manager endpoints."""

    def has_permission(self, request, view):
        u = request.user
        return bool(u and u.is_authenticated and u.role == "operator" and getattr(u, "operator_profile", None))


def _job_queryset(operator):
    return (
        services.jobs_for_operator(operator)
        .select_related("farmer__village", "service", "field__village", "field__original_unit", "execution")
        .prefetch_related("reservations__equipment", "execution__downtimes", "execution__photos", "fuel_logs")
    )


# ------------------------------------------------------------------ operator API
class OperatorJobViewSet(viewsets.ViewSet):
    """
    The operator's own jobs. EVERY queryset is filtered by the logged-in operator's reservations, so another
    operator's job id simply 404s. No money fields are ever returned here.
    """

    permission_classes = [IsFieldOperator]
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def _qs(self, request):
        return _job_queryset(request.user.operator_profile)

    def _get(self, request, pk):
        from django.shortcuts import get_object_or_404

        return get_object_or_404(self._qs(request), pk=pk)

    def _present(self, request, booking_id):
        return presenters.job_for_operator(self._qs(request).get(pk=booking_id))

    @extend_schema(responses={200: dict})
    def list(self, request):
        """Active + upcoming jobs (next 7 days) and recently finished ones (last 2 days). `?all=1` for everything."""
        qs = self._qs(request)
        if not request.query_params.get("all"):
            today = timezone.localdate()
            from django.db.models import Q

            qs = qs.filter(
                Q(status=Booking.Status.IN_PROGRESS)
                | Q(status=Booking.Status.SCHEDULED, scheduled_start__date__lte=today + timedelta(days=7))
                | Q(status=Booking.Status.COMPLETED, completed_at__date__gte=today - timedelta(days=2))
            )
        jobs = [presenters.job_for_operator(b) for b in qs.order_by("scheduled_start", "id")]
        return Response({"operator": request.user.operator_profile.name, "generated_at": timezone.now(), "results": jobs})

    @extend_schema(responses={200: dict})
    def retrieve(self, request, pk=None):
        return Response(presenters.job_for_operator(self._get(request, pk)))

    def _run(self, request, pk, op_type):
        booking = self._get(request, pk)
        ctx = operations.Context(request.user, request.user.operator_profile, booking)
        data = request.data.dict() if hasattr(request.data, "dict") else request.data
        operations.apply_operation(op_type, ctx, data)
        return Response(self._present(request, booking.id))

    @extend_schema(request=operations.StartIn, responses={200: dict})
    @action(detail=True, methods=["post"])
    def start(self, request, pk=None):
        return self._run(request, pk, "start")

    @extend_schema(request=operations.ReasonIn, responses={200: dict})
    @action(detail=True, methods=["post"])
    def pause(self, request, pk=None):
        return self._run(request, pk, "pause")

    @extend_schema(request=operations.ResumeIn, responses={200: dict})
    @action(detail=True, methods=["post"])
    def resume(self, request, pk=None):
        return self._run(request, pk, "resume")

    @extend_schema(request=operations.DowntimeIn, responses={200: dict})
    @action(detail=True, methods=["post"])
    def downtime(self, request, pk=None):
        return self._run(request, pk, "downtime")

    @extend_schema(request=operations.FuelIn, responses={200: dict})
    @action(detail=True, methods=["post"])
    def fuel(self, request, pk=None):
        return self._run(request, pk, "fuel")

    @extend_schema(request=operations.BreakdownIn, responses={200: dict})
    @action(detail=True, methods=["post"])
    def breakdown(self, request, pk=None):
        return self._run(request, pk, "breakdown")

    @extend_schema(request=operations.CompleteIn, responses={200: dict})
    @action(detail=True, methods=["post"])
    def complete(self, request, pk=None):
        return self._run(request, pk, "complete")

    @extend_schema(request=operations.ConfirmIn, responses={200: dict})
    @action(detail=True, methods=["post"])
    def confirm(self, request, pk=None):
        return self._run(request, pk, "confirm")

    @extend_schema(request=operations.PhotoIn, responses={200: dict})
    @action(detail=True, methods=["post"])
    def photo(self, request, pk=None):
        return self._run(request, pk, "photo")


class SyncOpIn(serializers.Serializer):
    op_id = serializers.UUIDField()
    type = serializers.ChoiceField(choices=list(operations.OPERATIONS))
    booking_id = serializers.IntegerField()
    timestamp = serializers.DateTimeField(required=False, allow_null=True)
    payload = serializers.DictField(required=False, default=dict)


class SyncIn(serializers.Serializer):
    operations = SyncOpIn(many=True, allow_empty=True)


def _strip_payload(payload):
    return {k: ("<image>" if k.endswith("_data") else v) for k, v in (payload or {}).items()}


def _result_json(row, replayed=False):
    return {"op_id": str(row.op_id), "status": row.status, "code": row.code, "message": row.message, "replayed": replayed}


class SyncView(APIView):
    """
    POST /fieldwork/sync/  {operations:[{op_id,type,booking_id,timestamp,payload}]}
    Idempotent on op_id: a replay returns the stored result and applies nothing. Ops run in the order sent.
    """

    permission_classes = [IsFieldOperator]
    MAX_OPS = 100

    @extend_schema(request=SyncIn, responses={200: dict})
    def post(self, request):
        body = SyncIn(data=request.data)
        body.is_valid(raise_exception=True)
        ops = body.validated_data["operations"]
        if len(ops) > self.MAX_OPS:
            raise BusinessError(f"Send at most {self.MAX_OPS} operations per request.", code="too_many_operations", status_code=400)
        operator = request.user.operator_profile
        results, touched = [], []
        for op in ops:
            results.append(self._one(request, operator, op))
            touched.append(op["booking_id"])
        jobs = [presenters.job_for_operator(b) for b in _job_queryset(operator).filter(pk__in=set(touched))]
        return Response({"results": results, "jobs": jobs, "synced_at": timezone.now()})

    def _one(self, request, operator, op):
        existing = SyncOperation.objects.filter(op_id=op["op_id"]).first()
        if existing:
            if existing.user_id != request.user.id:
                return {"op_id": str(op["op_id"]), "status": "rejected", "code": "op_id_in_use", "message": "Operation id already used.", "replayed": False}
            return _result_json(existing, replayed=True)

        booking = services.jobs_for_operator(operator).select_related("service").filter(pk=op["booking_id"]).first()
        base = {"op_id": op["op_id"], "user": request.user, "type": op["type"], "booking": booking,
                "client_timestamp": op.get("timestamp")}
        if booking is None:  # not (or no longer) assigned to this operator: rejected, nothing leaks about the job
            return self._store(base, SyncOperation.Status.REJECTED, "not_assigned", "This job is not assigned to you.", op)

        conflict = operations.detect_conflict(op["type"], booking)
        if conflict:
            return self._store(base, SyncOperation.Status.CONFLICT, conflict[0], conflict[1], op)

        payload = dict(op["payload"])
        if op.get("timestamp") and "at" not in payload:
            payload["at"] = op["timestamp"].isoformat()
        try:
            with transaction.atomic():
                operations.apply_operation(op["type"], operations.Context(request.user, operator, booking), payload)
                row = SyncOperation.objects.create(
                    status=SyncOperation.Status.APPLIED, code="ok", message="Applied", result={"payload": _strip_payload(op["payload"])}, **base
                )
            return _result_json(row)
        except IntegrityError:  # same op_id arrived twice at once: the other request won
            row = SyncOperation.objects.filter(op_id=op["op_id"]).first()
            if row:
                return _result_json(row, replayed=True)
            raise
        except ValidationError as exc:
            from config.exceptions import _first_message

            return self._store(base, SyncOperation.Status.REJECTED, "validation_error", _first_message(exc.detail), op)
        except BusinessError as exc:
            # 'job_closed'-style business conflicts are kept for review; other rule violations are plain rejections.
            kind = SyncOperation.Status.CONFLICT if exc.code in ("job_closed", "invalid_transition", "not_running", "not_paused") else SyncOperation.Status.REJECTED
            return self._store(base, kind, exc.code, exc.message, op)
        except Exception:  # unexpected: do NOT store, so the phone can safely retry later
            import logging

            logging.getLogger(__name__).exception("fieldwork sync op failed")
            return {"op_id": str(op["op_id"]), "status": "failed", "code": "server_error",
                    "message": "The server could not process this entry. It will be retried.", "replayed": False}

    def _store(self, base, status_value, code, message, op):
        try:
            row = SyncOperation.objects.create(
                status=status_value, code=code, message=message[:300], result={"payload": _strip_payload(op["payload"])}, **base
            )
        except IntegrityError:
            row = SyncOperation.objects.get(op_id=op["op_id"])
        return _result_json(row)


# ------------------------------------------------------------------ manager API
class VerifyIn(serializers.Serializer):
    approved_hours = serializers.DecimalField(max_digits=8, decimal_places=2, min_value=Decimal("0"), required=False, allow_null=True)
    approved_acres = serializers.DecimalField(max_digits=8, decimal_places=2, min_value=Decimal("0.01"), required=False, allow_null=True)
    accept = serializers.ChoiceField(choices=["recorded", "declared"], required=False)
    downtime = serializers.ListField(child=serializers.DictField(), required=False, default=list)
    note = serializers.CharField(max_length=300, required=False, allow_blank=True, default="")

    def validate_downtime(self, rows):
        out = []
        for r in rows:
            if "id" not in r or "billable" not in r:
                raise serializers.ValidationError("Each downtime decision needs 'id' and 'billable'.")
            out.append({"id": int(r["id"]), "billable": bool(r["billable"])})
        return out


class ExecutionViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, viewsets.GenericViewSet):
    """Manager review of recorded field work: list, inspect (photos, signature, downtime), verify."""

    permission_classes = [IsManager]
    filterset_fields = ["status", "needs_review", "operator", "equipment"]
    queryset = JobExecution.objects.select_related(
        "booking__farmer__village", "booking__service", "booking__invoice", "operator", "equipment"
    ).prefetch_related("downtimes", "photos")

    def list(self, request, *args, **kwargs):
        page = self.paginate_queryset(self.filter_queryset(self.get_queryset()))
        return self.get_paginated_response([presenters.execution_for_manager(e) for e in page])

    def retrieve(self, request, *args, **kwargs):
        return Response(presenters.execution_for_manager(self.get_object()))

    @extend_schema(request=VerifyIn, responses={200: dict})
    @action(detail=True, methods=["post"])
    def verify(self, request, pk=None):
        data = VerifyIn(data=request.data)
        data.is_valid(raise_exception=True)
        services.verify_execution(self.get_object(), request.user, **data.validated_data)
        return Response(presenters.execution_for_manager(self.get_queryset().get(pk=pk)))


class SyncConflictViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    """Offline entries that could not be applied cleanly, kept for a manager to look at."""

    permission_classes = [IsManager]
    pagination_class = None

    def get_queryset(self):
        qs = SyncOperation.objects.select_related("user", "booking").exclude(status=SyncOperation.Status.APPLIED)
        return qs if self.request.query_params.get("all") else qs.filter(resolved=False)

    def list(self, request, *args, **kwargs):
        return Response([{
            "id": r.id, "op_id": str(r.op_id), "type": r.type, "status": r.status, "code": r.code, "message": r.message,
            "booking": r.booking.reference if r.booking else None, "user": r.user.get_username(),
            "received_at": r.received_at, "client_timestamp": r.client_timestamp, "payload": r.result.get("payload"),
            "resolved": r.resolved,
        } for r in self.get_queryset()[:200]])

    @action(detail=True, methods=["post"])
    def resolve(self, request, pk=None):
        row = self.get_queryset().get(pk=pk)
        row.resolved = True
        row.save(update_fields=["resolved"])
        return Response({"id": row.id, "resolved": True})


class FuelLogIn(serializers.Serializer):
    equipment = serializers.PrimaryKeyRelatedField(queryset=Equipment.objects.all())
    booking = serializers.PrimaryKeyRelatedField(queryset=Booking.objects.all(), required=False, allow_null=True)
    filled_at = serializers.DateTimeField(required=False)
    litres = serializers.DecimalField(max_digits=7, decimal_places=2, min_value=Decimal("0.01"))
    cost_per_litre = serializers.DecimalField(max_digits=7, decimal_places=2, min_value=Decimal("0.01"), required=False, allow_null=True)
    total_cost = serializers.DecimalField(max_digits=10, decimal_places=2, min_value=Decimal("0.01"), required=False, allow_null=True)
    meter_reading = serializers.DecimalField(max_digits=8, decimal_places=1, min_value=Decimal("0"), required=False, allow_null=True)
    receipt_reference = serializers.CharField(max_length=60, required=False, allow_blank=True, default="")
    notes = serializers.CharField(max_length=250, required=False, allow_blank=True, default="")
    receipt_photo = serializers.ImageField(required=False, allow_null=True)


class ReviewIn(serializers.Serializer):
    status = serializers.ChoiceField(choices=["cleared", "followup"])
    note = serializers.CharField(max_length=250, required=False, allow_blank=True, default="")


class FuelLogViewSet(viewsets.GenericViewSet):
    """Manager fuel register: fills, spend per machine, consumption and rule-based 'for review' flags."""

    permission_classes = [IsManager]
    parser_classes = [JSONParser, MultiPartParser, FormParser]
    queryset = FuelLog.objects.select_related("equipment", "booking", "operator")
    filterset_fields = ["equipment", "booking"]

    def _filtered(self, request):
        qs = self.filter_queryset(self.get_queryset())
        p = request.query_params
        if p.get("date_from"):
            qs = qs.filter(filled_at__date__gte=p["date_from"])
        if p.get("date_to"):
            qs = qs.filter(filled_at__date__lte=p["date_to"])
        return qs

    def _flags_for(self, qs):
        """Flags are computed over each machine's FULL history so a date filter never hides the comparison data."""
        ids = set(qs.values_list("equipment_id", flat=True))
        by_machine, flags = {}, {}
        for log in FuelLog.objects.filter(equipment_id__in=ids).select_related("equipment"):
            by_machine.setdefault(log.equipment_id, []).append(log)
        stats = {}
        for eid, logs in by_machine.items():
            stats[eid], f = services.analyse_machine_fuel(logs)
            flags.update(f)
        return stats, flags

    def _active(self, log, flags):
        return [] if log.review_status == "cleared" else flags.get(log.id, [])

    def list(self, request):
        qs = self._filtered(request)
        page = self.paginate_queryset(qs)
        _, flags = self._flags_for(qs)
        return self.get_paginated_response([presenters.fuel_json(l, self._active(l, flags)) for l in page])

    def create(self, request):
        data = FuelLogIn(data=request.data)
        data.is_valid(raise_exception=True)
        v = data.validated_data
        log = services.record_fuel(
            equipment=v["equipment"], booking=v.get("booking"), litres=v["litres"], cost_per_litre=v.get("cost_per_litre"),
            total_cost=v.get("total_cost"), meter_reading=v.get("meter_reading"), filled_at=v.get("filled_at"),
            receipt_photo=v.get("receipt_photo"), receipt_reference=v["receipt_reference"], notes=v["notes"],
        )
        _, flags = self._flags_for(FuelLog.objects.filter(pk=log.pk))
        return Response(presenters.fuel_json(log, self._active(log, flags)), status=status.HTTP_201_CREATED)

    @extend_schema(responses={200: dict})
    @action(detail=False, methods=["get"])
    def summary(self, request):
        """Per machine: spend, litres, litres per engine hour, cost per engine hour, number flagged. Plus totals."""
        qs = self._filtered(request)
        stats, flags = self._flags_for(qs)
        machines = {}
        for log in qs:
            m = machines.setdefault(log.equipment_id, {
                "equipment": log.equipment_id, "label": f"{log.equipment.code} {log.equipment.name}", "category": log.equipment.category,
                "fills": 0, "litres": Decimal(0), "spend": Decimal(0), "flagged": 0,
            })
            m["fills"] += 1
            m["litres"] += log.litres
            m["spend"] += log.total_cost
            m["flagged"] += 1 if self._active(log, flags) else 0
        rows = []
        for eid, m in machines.items():
            s = stats.get(eid, {})
            m["litres_per_hour"] = round(s["litres_per_hour"], 2) if s.get("litres_per_hour") else None
            m["cost_per_hour"] = round(s["cost_per_hour"], 2) if s.get("cost_per_hour") else None
            m["metered_hours"] = s.get("metered_hours")
            rows.append(m)
        rows.sort(key=lambda r: r["spend"], reverse=True)
        rates = [r["litres_per_hour"] for r in rows if r["litres_per_hour"]]
        return Response({
            "machines": rows,
            "totals": {"fills": sum(r["fills"] for r in rows), "litres": sum((r["litres"] for r in rows), Decimal(0)),
                       "spend": sum((r["spend"] for r in rows), Decimal(0)), "flagged": sum(r["flagged"] for r in rows)},
            "rules": {k: services.rule(k) for k in ("fuel_spike_pct", "fuel_min_samples", "fuel_repeat_window_hours", "fuel_repeat_min_hours")},
            "fleet_median_litres_per_hour": sorted(rates)[len(rates) // 2] if rates else None,
        })

    @extend_schema(responses={200: dict})
    @action(detail=False, methods=["get"])
    def flagged(self, request):
        """Fills that tripped a review rule, each with the rule that flagged it."""
        qs = self._filtered(request)
        _, flags = self._flags_for(qs)
        out = [presenters.fuel_json(l, self._active(l, flags)) for l in qs if self._active(l, flags)]
        return Response(out)

    @extend_schema(request=ReviewIn, responses={200: dict})
    @action(detail=True, methods=["post"])
    def review(self, request, pk=None):
        from django.shortcuts import get_object_or_404

        log = get_object_or_404(self.get_queryset(), pk=pk)
        data = ReviewIn(data=request.data)
        data.is_valid(raise_exception=True)
        log.review_status, log.review_note = data.validated_data["status"], data.validated_data["note"]
        log.reviewed_by, log.reviewed_at = request.user, timezone.now()
        log.save(update_fields=["review_status", "review_note", "reviewed_by", "reviewed_at"])
        _, flags = self._flags_for(FuelLog.objects.filter(pk=log.pk))
        return Response(presenters.fuel_json(log, self._active(log, flags)))
