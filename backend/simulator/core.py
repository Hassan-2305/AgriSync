"""
Run harness for the Scenario Simulator.

ISOLATION GUARANTEE: every scenario runs inside ONE database transaction that is always rolled back
(a private exception is raised at the end of the `with transaction.atomic()` block). The real business functions
(scheduler engine, recovery engine, tool settlement, field-work verification, invoices, payments) write their rows
normally, we SNAPSHOT what they produced into plain JSON, and PostgreSQL then discards every row. Only the
`SimulationRun` row (created before the transaction starts) survives. A cross-check of live row counts taken
before and after is stored with each run.

Concurrency: a transaction-level advisory lock serialises simulation runs, and a run holds row locks on the fleet
for the (short) duration of the transaction, exactly like a real scheduling action would.
"""
import json
import logging
import random
import threading
import time as _time
from unittest import mock
from datetime import date, datetime, time, timedelta
from decimal import Decimal

from django.apps import apps
from django.db import connection, transaction
from django.utils import timezone

from config.exceptions import BusinessError

from .models import SimulationRun

log = logging.getLogger(__name__)
LOCK_KEY = 727_001
LABEL = "SIMULATED"

# Tables whose row counts are compared before / after a run (the isolation cross-check).
COUNTED = [
    "bookings.Booking", "scheduling.Reservation", "scheduling.OperatorLeave", "scheduling.SchedulePlan",
    "farmers.Farmer", "crm.FarmField", "equipment.Equipment", "equipment.Operator",
    "finance.Invoice", "finance.Payment", "finance.CreditNote", "finance.InvoiceLine",
    "toolrental.ToolUnit", "toolrental.ToolRental", "toolrental.DepositLedger",
    "fieldwork.JobExecution", "fieldwork.JobDowntime", "fleet.BreakdownIncident", "fleet.MaintenanceOrder",
    "fleet.RecoveryProposal", "fleet.RecoveryItem", "weather.WeatherSimulation", "weather.FieldReadiness",
    "weather.VillageWeather",
]


class _Rollback(Exception):
    """Raised on purpose at the end of every run so the transaction is discarded."""


class _Encoder(json.JSONEncoder):
    def default(self, o):  # noqa: D401
        if isinstance(o, Decimal):
            return float(o)
        if isinstance(o, datetime):
            return (timezone.localtime(o) if timezone.is_aware(o) else o).isoformat()
        if isinstance(o, (date, time)):
            return o.isoformat()
        if isinstance(o, timedelta):
            return o.total_seconds()
        if isinstance(o, (set, frozenset)):
            return sorted(o)
        return str(o)


def jsonable(obj):
    return json.loads(json.dumps(obj, cls=_Encoder))


def live_counts():
    out = {}
    for label in COUNTED:
        try:
            out[label] = apps.get_model(label).objects.count()
        except LookupError:  # a module that does not exist in this deployment
            continue
    return out


def equipment_digest():
    """Machine statuses and hour meters: a rolled-back run must leave them untouched."""
    Equipment = apps.get_model("equipment.Equipment")
    return [[e.code, e.status, str(e.engine_hours)] for e in Equipment.objects.order_by("code")]


class Sim:
    """Mutable context handed to a scenario: seeded randomness, the clock, and the output being collected."""

    def __init__(self, spec, params, user, seed):
        self.spec, self.params, self.user, self.seed = spec, params, user, seed
        self.rng = random.Random(seed)
        self.now = timezone.now()
        self.timeline, self.assumptions, self.narrative = [], [], []
        self.before, self.after, self.result = {}, {}, {}
        self.manager = user if getattr(user, "pk", None) else None

    # ---- output helpers
    def event(self, label, detail="", kind="info", at=None, data=None):
        self.timeline.append({"seq": len(self.timeline) + 1, "at": at or self.now, "kind": kind, "label": label,
                              "detail": detail, "data": data or {}})

    def assume(self, text):
        if text not in self.assumptions:
            self.assumptions.append(text)

    def say(self, text):
        self.narrative.append(text)


def _sorted_timeline(events):
    """Chronological by simulated clock time; ties keep the order in which the engines produced them."""
    return sorted(events, key=lambda e: (e["at"], e["seq"]))


def execute(spec, params, user):
    """Run one scenario (synchronously) and return the stored SimulationRun."""
    seed = int(params.get("seed", 42))
    run = SimulationRun.objects.create(
        scenario=spec.key, title=spec.title, params=jsonable(params), seed=seed,
        created_by=user if getattr(user, "pk", None) else None)
    counts_before, digest_before = live_counts(), equipment_digest()
    started = _time.monotonic()
    status, error = SimulationRun.Status.COMPLETED, ""
    # SIMULATION CLOCK: fixed at 10:00 today for THIS thread only (other requests keep the real clock), so the result never
    # depends on the time of day the button is pressed.
    anchor = timezone.make_aware(datetime.combine(timezone.localdate(), time(10, 0)))
    real_now, ident = timezone.now, threading.get_ident()
    clock = lambda: anchor if threading.get_ident() == ident else real_now()  # noqa: E731
    sim = None
    try:
        with mock.patch.object(timezone, "now", clock):
            sim = Sim(spec, params, user, seed)
            sim.assume("Simulation clock is fixed at 10:00 today, so results do not depend on the time of day you press Run.")
            with transaction.atomic():
                with connection.cursor() as cur:
                    cur.execute("SELECT pg_advisory_xact_lock(%s)", [LOCK_KEY])
                spec.run(sim)
                raise _Rollback()  # <- the ONLY way out of a successful run: everything above is discarded
    except _Rollback:
        pass
    except BusinessError as exc:
        status, error = SimulationRun.Status.FAILED, f"{exc.message} ({exc.code})"
    except Exception as exc:  # noqa: BLE001 - a failing scenario must never break the API
        log.exception("simulation %s failed", spec.key)
        status, error = SimulationRun.Status.FAILED, f"{type(exc).__name__}: {exc}"
    sim = sim or Sim(spec, params, user, seed)
    counts_after, digest_after = live_counts(), equipment_digest()
    changed = {k: [counts_before[k], counts_after[k]] for k in counts_before if counts_before[k] != counts_after.get(k)}
    run.status = status
    run.error = error
    run.finished_at = timezone.now()
    run.duration_ms = int((_time.monotonic() - started) * 1000)
    run.result = jsonable(sim.result) if status == SimulationRun.Status.COMPLETED else {}
    run.timeline = jsonable(_sorted_timeline(sim.timeline))
    run.metrics_before, run.metrics_after = jsonable(sim.before), jsonable(sim.after)
    run.narrative, run.assumptions = jsonable(sim.narrative), jsonable(sim.assumptions)
    run.isolation = {
        "method": "transaction rolled back after the run", "tables_checked": len(counts_before),
        "counts_before": counts_before, "counts_after": counts_after,
        "identical": not changed and digest_before == digest_after,
        "changed": changed, "equipment_unchanged": digest_before == digest_after,
        "note": ("Counts are compared before and after the run. A difference could only come from other people "
                 "working in the system while the simulation ran." if changed else "Live row counts and machine statuses are identical."),
    }
    run.save()
    return run
