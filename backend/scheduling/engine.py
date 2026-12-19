"""
KrishiFlow Autopilot - scheduling engine v2.

An explainable, constraint-aware GREEDY allocator. It is NOT a global optimiser: bookings are taken one at a
time in queue order and each gets the earliest slot where every hard constraint holds; among the options that
satisfy them, soft preferences (weights in scheduling.models.SchedulingConfig) choose the winner. Because the
decision is made with real data, the explanation strings are built from the same checks that decided it.

HARD constraints (never overridden by urgency or any weight)
    * machine status must be "available" (maintenance / breakdown / out of service excluded)
    * fleet.services.is_allocatable(equipment) - e.g. mandatory service overdue (optional hook, see _fleet_allocatable)
    * no overlapping reservation (also enforced by PostgreSQL exclusion constraints)
    * tractor <-> attachment compatibility is explicit
    * operator: active, has the skill, shift covers the job, not on leave (OperatorLeave), not on another job
    * travel buffer between two jobs of the SAME machine/operator on the same day (haversine / TRAVEL_SPEED_KMPH,
      an ESTIMATE - straight-line distance at an average speed, not road routing; first job of the day starts at the depot)
    * requested date / preferred time / needed_by deadline / working hours / horizon
    * weather: weather.services.date_is_restricted(village_id, date) - only blocks when the manager enabled it
SOFT preferences (rank the options that survived): load balance, less travel, less idle time, same-village grouping.
"""
import logging
import math
from collections import defaultdict, namedtuple
from dataclasses import dataclass, field
from datetime import datetime, time, timedelta

from django.conf import settings
from django.utils import timezone

from bookings.models import Booking, Service
from equipment.models import Category, Equipment, Operator

from .models import OperatorLeave, Reservation, SchedulingConfig

log = logging.getLogger(__name__)
LABELS = dict(Category.choices)
Entry = namedtuple("Entry", "start end loc booking_id ref place")
Issue = namedtuple("Issue", "code text")


# ------------------------------------------------------------------ small helpers
def overlaps(a_start, a_end, b_start, b_end):
    """Half-open intervals [start, end): a job ending at 10:00 does not clash with one starting at 10:00."""
    return a_start < b_end and b_start < a_end


def day_window(day):
    start = timezone.make_aware(datetime.combine(day, time(settings.SCHEDULE_DAY_START_HOUR)))
    end = timezone.make_aware(datetime.combine(day, time(settings.SCHEDULE_DAY_END_HOUR)))
    return start, end


def round_up_to_slot(moment):
    slot = settings.SCHEDULE_SLOT_MINUTES * 60
    seconds = int(moment.timestamp())
    return datetime.fromtimestamp(((seconds + slot - 1) // slot) * slot, tz=moment.tzinfo)


def local_date(moment):
    return timezone.localtime(moment).date()


def hhmm(moment):
    return timezone.localtime(moment).strftime("%H:%M")


def stamp(moment):
    return timezone.localtime(moment).strftime("%a %d %b %H:%M")


def haversine_km(a, b):
    """Great-circle distance between two (lat, lon) points in km."""
    (lat1, lon1), (lat2, lon2) = a, b
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lon2 - lon1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 6371.0088 * 2 * math.asin(math.sqrt(h))


def travel_minutes_for(km):
    """ESTIMATE: straight-line km / average speed, rounded up to whole minutes."""
    return int(math.ceil(km / settings.TRAVEL_SPEED_KMPH * 60)) if km > 0 else 0


def depot_point():
    return (settings.DEPOT_LAT, settings.DEPOT_LON)


def booking_location(booking):
    """((lat, lon) | None, place name). Field coordinates first, else the farmer's village centre, else unknown."""
    f = booking.field
    if f is not None and f.latitude is not None and f.longitude is not None:
        return (float(f.latitude), float(f.longitude)), (f.village.name if getattr(f, "village_id", None) else f.name)
    v = booking.farmer.village
    if v.latitude is not None and v.longitude is not None:
        return (float(v.latitude), float(v.longitude)), v.name
    return None, v.name


# ------------------------------------------------------------------ optional hooks from other apps
def _weather_restricted(village_id, day):
    """(restricted?, reason). A missing weather module (or any failure in it) means 'not restricted'."""
    try:
        from weather.services import date_is_restricted
    except ImportError:
        return False, ""
    try:
        restricted, reason = date_is_restricted(village_id, day)
        return bool(restricted), reason or ""
    except Exception:  # noqa: BLE001 - a weather failure must never stop dispatch
        log.warning("weather restriction check failed", exc_info=True)
        return False, ""


def _fleet_allocatable(equipment):
    """(ok?, reason). Fleet engineer's hook for e.g. mandatory service overdue. Missing module -> allowed."""
    try:
        from fleet.services import is_allocatable
    except ImportError:
        return True, ""
    try:
        ok, reason = is_allocatable(equipment)
        return bool(ok), reason or ""
    except Exception:  # noqa: BLE001
        log.warning("fleet allocatable check failed", exc_info=True)
        return True, ""


# ------------------------------------------------------------------ candidate start times (unchanged rules)
def candidate_starts(booking, now):
    """Earliest first. Never in the past, never beyond the horizon or the 'needed by' date."""
    first_day = max(booking.requested_date, timezone.localtime(now).date())
    last_day = first_day + timedelta(days=settings.SCHEDULE_HORIZON_DAYS)
    if booking.needed_by:
        last_day = min(last_day, booking.needed_by)
    duration = timedelta(hours=float(booking.estimated_duration_hours))
    step = timedelta(minutes=settings.SCHEDULE_SLOT_MINUTES)
    day = first_day
    while day <= last_day:
        window_start, window_end = day_window(day)
        earliest = max(window_start, round_up_to_slot(now))
        if day == booking.requested_date and booking.preferred_time:
            earliest = max(earliest, timezone.make_aware(datetime.combine(day, booking.preferred_time)))
        if booking.service.billing_unit == Service.Unit.DAY:
            if earliest < window_end:
                yield earliest
        else:
            start = earliest
            while start + duration <= window_end:
                yield start
                start += step
        day += timedelta(days=1)


# ------------------------------------------------------------------ queue order (fair + urgency)
URGENCY_LABELS = {0: "normal", 1: "high", 2: "critical"}


def queue_order(bookings, cfg=None, now=None):
    """
    Returns [(booking, info)] in dispatch order. FAIR QUEUE rule: first come, first served (created_at) is the
    base. If cfg.urgency_enabled, higher urgency is served first; a request that has waited cfg.aging_hours gains
    one level so low-urgency requests cannot wait forever. Hard constraints are never touched by urgency.
    """
    cfg = cfg or SchedulingConfig.load()
    now = now or timezone.now()
    bookings = list(bookings)
    fair = sorted(bookings, key=lambda b: (b.created_at, b.id))
    fair_pos = {b.id: i + 1 for i, b in enumerate(fair)}

    def effective(b):
        # FAIRNESS: a claimed urgency counts only when a reason is on record (so nobody can jump the queue by just asking).
        level, aged = (b.urgency if (b.urgency_reason or '').strip() else 0), False
        if cfg.urgency_enabled and cfg.aging_hours and level < 2 and now - b.created_at >= timedelta(hours=cfg.aging_hours):
            level, aged = level + 1, True
        return (level if cfg.urgency_enabled else 0), aged

    ordered = sorted(bookings, key=lambda b: (-effective(b)[0], b.created_at, b.id)) if cfg.urgency_enabled else fair
    out = []
    for i, b in enumerate(ordered):
        level, aged = effective(b)
        jumped = fair_pos[b.id] - (i + 1)
        if aged:
            reason = (f"Waited over {cfg.aging_hours} h, so urgency was raised from {URGENCY_LABELS[b.urgency]} to "
                      f"{URGENCY_LABELS[level]} (anti-starvation rule).")
        elif level > 0 and jumped > 0:
            why = f" ({b.urgency_reason})" if b.urgency_reason else ""
            reason = f"{URGENCY_LABELS[level].capitalize()} urgency{why}: served ahead of {jumped} earlier-arriving request{'s' if jumped != 1 else ''}."
        elif level > 0:
            why = f" ({b.urgency_reason})" if b.urgency_reason else ""
            reason = f"{URGENCY_LABELS[level].capitalize()} urgency{why}; it was already at the front of the fair queue."
        elif cfg.urgency_enabled and jumped < 0:
            reason = f"First come, first served; {-jumped} higher-urgency request{'s' if -jumped != 1 else ''} go first."
        else:
            reason = f"First come, first served: arrived number {fair_pos[b.id]} of {len(bookings)}."
        if b.urgency and not (b.urgency_reason or '').strip():
            reason += f" {URGENCY_LABELS[b.urgency].capitalize()} urgency was requested without a recorded reason, so it was treated as normal priority."
        out.append((b, dict(position=i + 1, fair_position=fair_pos[b.id], total=len(bookings), urgency=b.urgency,
                            effective_urgency=level, urgency_label=URGENCY_LABELS[level], aged=aged, reason=reason)))
    return out


# ------------------------------------------------------------------ results
@dataclass
class Plan:
    start: datetime
    end: datetime
    equipment: list = field(default_factory=list)
    operator: Operator | None = None


@dataclass
class Decision:
    booking: Booking
    ok: bool
    message: str
    plan: Plan | None = None
    explanation: dict = field(default_factory=dict)

    def as_item(self):
        """JSON-safe description used by previews, apply and the UI."""
        b = self.booking
        item = dict(
            booking=b.id, reference=b.reference, farmer_name=b.farmer.name, village_name=b.farmer.village.name,
            service_name=b.service.name, urgency=b.urgency, scheduled=self.ok, message=self.message,
            explanation=self.explanation,
        )
        if self.plan:
            item.update(
                start=self.plan.start.isoformat(), end=self.plan.end.isoformat(),
                equipment=[dict(id=m.id, code=m.code, name=m.name, category=m.category) for m in self.plan.equipment],
                operator=dict(id=self.plan.operator.id, name=self.plan.operator.name) if self.plan.operator else None,
            )
        return item


# ------------------------------------------------------------------ the context: everything the checks need
class Context:
    """
    A read-only snapshot (loaded with a few queries) plus an in-memory overlay of proposed reservations,
    so a batch run sees its own earlier choices. `exclude_booking_ids` hides a booking's current reservations
    (used when validating a reschedule of that booking).
    """

    def __init__(self, now=None, cfg=None, exclude_booking_ids=()):
        self.now = now or timezone.now()
        self.cfg = cfg or SchedulingConfig.load()
        self.equipment = list(Equipment.objects.prefetch_related("compatible_tractors").order_by("code"))
        for m in self.equipment:
            m._compat = {t.id for t in m.compatible_tractors.all()}
        self.operators = list(Operator.objects.order_by("name"))
        self.by_category = defaultdict(list)
        for m in self.equipment:
            self.by_category[m.category].append(m)
        self.leaves = defaultdict(list)
        for lv in OperatorLeave.objects.filter(end_date__gte=timezone.localdate() - timedelta(days=1)):
            self.leaves[lv.operator_id].append(lv)
        self.busy = defaultdict(list)
        reservations = (Reservation.objects.filter(end__gt=self.now - timedelta(days=1))
                        .exclude(booking_id__in=list(exclude_booking_ids))
                        .select_related("booking__field__village", "booking__farmer__village"))
        for r in reservations:
            key = ("equipment", r.equipment_id) if r.equipment_id else ("operator", r.operator_id)
            loc, place = booking_location(r.booking)
            self.busy[key].append(Entry(r.start, r.end, loc, r.booking_id, r.booking.reference, place))
        self._weather, self._fleet = {}, {}

    # ---- lookups
    def held(self, key):
        return len(self.busy.get(key, []))

    def commit(self, decision):
        """Overlay a decided plan so later bookings in the same run avoid it."""
        if not decision.ok:
            return
        b, p = decision.booking, decision.plan
        loc, place = booking_location(b)
        entry = Entry(p.start, p.end, loc, b.id, b.reference, place)
        for m in p.equipment:
            self.busy[("equipment", m.id)].append(entry)
        if p.operator:
            self.busy[("operator", p.operator.id)].append(entry)

    def weather_issue(self, booking, start):
        village_id = booking.field.village_id if booking.field_id and booking.field.village_id else booking.farmer.village_id
        day = local_date(start)
        key = (village_id, day)
        if key not in self._weather:
            self._weather[key] = _weather_restricted(village_id, day)
        restricted, reason = self._weather[key]
        return Issue("weather", f"{day:%a %d %b} blocked by weather rule: {reason or 'field work restricted'}") if restricted else None

    def fleet_issue(self, m):
        if m.id not in self._fleet:
            self._fleet[m.id] = _fleet_allocatable(m)
        ok, reason = self._fleet[m.id]
        return None if ok else Issue("service_overdue", f"{m.code} cannot be allocated: {reason or 'mandatory service overdue'}")

    # ---- travel (ESTIMATE)
    def approach(self, key, label, start, end, loc, place, day_job=True):
        """
        Travel facts for placing a job [start, end) at `loc` on this resource: where it comes from, the estimated
        km / minutes, idle time before the job, and whether the previous / next job on the same day leaves enough
        room. The first job of a day starts from the depot at the opening hour.
        """
        info = dict(km=0.0, minutes=0, origin="depot", gap_hours=0.0, adjacent=False, problem=None, estimate=True)
        if loc is None or not day_job:
            info["origin"] = None
            return info
        day = local_date(start)
        entries = [e for e in self.busy.get(key, []) if local_date(e.start) == day and local_date(e.end - timedelta(seconds=1)) == day]
        prev = max((e for e in entries if e.end <= start), key=lambda e: e.end, default=None)
        nxt = min((e for e in entries if e.start >= end), key=lambda e: e.start, default=None)
        if prev:
            origin_loc, free_from, info["origin"] = prev.loc, prev.end, prev.ref
        else:
            origin_loc, free_from = depot_point(), day_window(day)[0]
        if origin_loc is not None:
            info["km"] = round(haversine_km(origin_loc, loc), 1)
            info["minutes"] = travel_minutes_for(info["km"])
        else:
            info["origin"] = prev.ref if prev else None
        needed = free_from + timedelta(minutes=info["minutes"])
        info["gap_hours"] = max(0.0, (start - needed).total_seconds() / 3600)
        info["adjacent"] = bool(prev and prev.place == place and (start - prev.end) <= timedelta(hours=1))
        if self.cfg.travel_buffer_enabled:
            if needed > start:
                src = f"{prev.ref} ({prev.place})" if prev else "the depot"
                info["problem"] = (f"{label} needs about {info['minutes']} min travel (estimate) from {src} and is free there only "
                                   f"from {hhmm(free_from)}, so it cannot reach the job by {hhmm(start)}")
            elif nxt and nxt.loc is not None:
                mins = travel_minutes_for(haversine_km(loc, nxt.loc))
                if end + timedelta(minutes=mins) > nxt.start:
                    info["problem"] = (f"{label} would not reach {nxt.ref} ({nxt.place}) by {hhmm(nxt.start)}: about {mins} min "
                                       f"travel (estimate) is needed after this job ends at {hhmm(end)}")
        else:
            info["problem"] = None
        return info

    # ---- hard-constraint checks: each returns an Issue or None
    def equipment_issue(self, m, start, end, loc, place, day_job):
        if m.status != Equipment.Status.AVAILABLE:
            return Issue("maintenance", f"{m.code} is {Equipment.Status(m.status).label.lower()}")
        fleet = self.fleet_issue(m)
        if fleet:
            return fleet
        for e in self.busy.get(("equipment", m.id), []):
            if overlaps(start, end, e.start, e.end):
                return Issue("booked", f"{m.code} is already reserved for {e.ref} ({stamp(e.start)}-{hhmm(e.end)})")
        info = self.approach(("equipment", m.id), m.code, start, end, loc, place, day_job)
        return Issue("travel", info["problem"]) if info["problem"] else None

    def operator_issue(self, o, skill, start, end, loc, place, day_job):
        if not o.is_active:
            return Issue("inactive", f"{o.name} is inactive")
        if skill and skill not in o.skills:
            return Issue("no_skill", f"{o.name} is not qualified for {LABELS.get(skill, skill).lower()} work")
        lt, le = timezone.localtime(start).time(), timezone.localtime(end).time()
        if not (o.shift_start <= lt and le <= o.shift_end):
            return Issue("off_shift", f"{o.name}'s shift is {o.shift_start:%H:%M}-{o.shift_end:%H:%M}, the job needs {lt:%H:%M}-{le:%H:%M}")
        for d in {local_date(start), local_date(end - timedelta(seconds=1))}:
            for lv in self.leaves.get(o.id, []):
                if lv.start_date <= d <= lv.end_date:
                    return Issue("on_leave", f"{o.name} is on leave {lv.start_date:%d %b}-{lv.end_date:%d %b}" + (f" ({lv.reason})" if lv.reason else ""))
        for e in self.busy.get(("operator", o.id), []):
            if overlaps(start, end, e.start, e.end):
                return Issue("booked", f"{o.name} is already on {e.ref} ({stamp(e.start)}-{hhmm(e.end)})")
        info = self.approach(("operator", o.id), o.name, start, end, loc, place, day_job)
        return Issue("travel", info["problem"]) if info["problem"] else None

    # ---- soft preference score (lower is better)
    def score(self, key, label, start, end, loc, place, day_job):
        info = self.approach(key, label, start, end, loc, place, day_job)
        c = self.cfg
        total = (c.weight_load * self.held(key) + c.weight_travel * info["km"] + c.weight_idle * info["gap_hours"]
                 - (c.weight_group if info["adjacent"] else 0))
        info["score"] = round(total, 2)
        info["held"] = self.held(key)
        return total, info

    # ---- compatibility
    @staticmethod
    def compatible(chosen):
        tractors = [e for e in chosen if e.category == Category.TRACTOR]
        for att in (e for e in chosen if e.category != Category.TRACTOR):
            if any(t.id not in att._compat for t in tractors):
                return False
        return True

    # ---- one slot
    def plan_slot(self, service, start, end, loc, place, day_job):
        """Return (machines, operator, infos) if every required resource can be had in [start, end), else None."""
        categories = list(service.required_categories)
        infos = {}

        def ranked(category):
            options = []
            for m in self.by_category.get(category, []):
                if self.equipment_issue(m, start, end, loc, place, day_job) is None:
                    s, info = self.score(("equipment", m.id), m.code, start, end, loc, place, day_job)
                    infos[("equipment", m.id)] = info
                    options.append((s, m.code, m))
            return [m for _, _, m in sorted(options)]

        def search(i, chosen):
            if i == len(categories):
                return chosen
            for m in ranked(categories[i]):
                if self.compatible(chosen + [m]):
                    found = search(i + 1, chosen + [m])
                    if found:
                        return found
            return None

        machines = search(0, [])
        if machines is None:
            return None
        operator = None
        if service.operator_skill:
            options = []
            for o in self.operators:
                if self.operator_issue(o, service.operator_skill, start, end, loc, place, day_job) is None:
                    s, info = self.score(("operator", o.id), o.name, start, end, loc, place, day_job)
                    infos[("operator", o.id)] = info
                    options.append((s, o.name, o))
            if not options:
                return None
            operator = min(options)[2]
        return machines, operator, infos

    # ---- explanation
    def explain_excluded(self, service, start, end, loc, place, day_job, chosen=(), operator=None, infos=None):
        """Why each OTHER candidate was not used, at this slot. Strings come from the same checks that decide."""
        infos = infos or {}
        chosen_ids = {m.id for m in chosen}
        out = []
        for category in service.required_categories:
            candidates = self.by_category.get(category, [])
            pool_free = sum(1 for m in candidates if self.equipment_issue(m, start, end, loc, place, day_job) is None)
            mine = next((m for m in chosen if m.category == category), None)
            for m in candidates:
                if m.id in chosen_ids:
                    continue
                issue = self.equipment_issue(m, start, end, loc, place, day_job)
                if issue:
                    out.append(dict(kind="equipment", id=m.id, name=m.code, category=category, code=issue.code, reason=issue.text))
                    continue
                others = [c for c in chosen if c.category != category]
                if others and not self.compatible(others + [m]):
                    if m.category == Category.TRACTOR:
                        att = next((a for a in others if a.category != Category.TRACTOR and m.id not in a._compat), None)
                        text = f"{m.code} cannot pull {att.code}: not listed as compatible" if att else f"{m.code} is not compatible with the other chosen machines"
                    else:
                        tr = next((t for t in others if t.category == Category.TRACTOR and t.id not in m._compat), None)
                        text = f"{m.code} is not listed as compatible with {tr.code}" if tr else f"{m.code} is not compatible with the other chosen machines"
                    out.append(dict(kind="equipment", id=m.id, name=m.code, category=category, code="incompatible", reason=text))
                    continue
                info = infos.get(("equipment", m.id)) or self.score(("equipment", m.id), m.code, start, end, loc, place, day_job)[1]
                win = infos.get(("equipment", mine.id)) if mine else None
                cmp_txt = ""
                if win:
                    cmp_txt = (f" (score {info['score']} vs {win['score']}; est. travel {info['km']} km vs {win['km']} km; "
                               f"{info['held']} vs {win['held']} jobs held)")
                out.append(dict(kind="equipment", id=m.id, name=m.code, category=category, code="ranked_lower",
                                reason=f"{m.code} was also free but ranked lower{cmp_txt}"))
            _ = pool_free
        if service.operator_skill:
            for o in self.operators:
                if operator and o.id == operator.id:
                    continue
                issue = self.operator_issue(o, service.operator_skill, start, end, loc, place, day_job)
                if issue:
                    out.append(dict(kind="operator", id=o.id, name=o.name, category=service.operator_skill, code=issue.code, reason=issue.text))
                else:
                    info = infos.get(("operator", o.id)) or self.score(("operator", o.id), o.name, start, end, loc, place, day_job)[1]
                    win = infos.get(("operator", operator.id)) if operator else None
                    cmp_txt = f" (score {info['score']} vs {win['score']})" if win else ""
                    out.append(dict(kind="operator", id=o.id, name=o.name, category=service.operator_skill, code="ranked_lower",
                                    reason=f"{o.name} was also free but ranked lower{cmp_txt}"))
        return out

    def build_explanation(self, booking, plan, infos, loc, place, day_job, queue, first_start, skipped):
        service = booking.service
        machines, operator, start, end = plan.equipment, plan.operator, plan.start, plan.end
        tractors = [m for m in machines if m.category == Category.TRACTOR]
        attachments = [m for m in machines if m.category != Category.TRACTOR]
        reasons = []
        for m in machines:
            info = infos.get(("equipment", m.id), {})
            parts = []
            if m.category == Category.TRACTOR and attachments:
                parts.append("compatible with " + ", ".join(a.code for a in attachments))
            elif m.category != Category.TRACTOR and tractors:
                parts.append("compatible with " + ", ".join(t.code for t in tractors))
            parts.append(f"no overlapping reservation {hhmm(start)}-{hhmm(end)}")
            if loc is not None and info.get("origin") is not None:
                parts.append(f"{info['km']} km (est.) from {info['origin'] if info['origin'] != 'depot' else 'the depot'}")
            if info.get("adjacent"):
                parts.append(f"continues straight after a job in {place}")
            pool = sum(1 for c in self.by_category.get(m.category, []) if c.status == Equipment.Status.AVAILABLE)
            parts.append("only usable machine of its kind" if pool <= 1 else f"best-ranked of {pool} in service ({info.get('held', 0)} jobs already held)")
            reasons.append(f"{m.code} chosen: " + "; ".join(parts))
        if operator:
            info = infos.get(("operator", operator.id), {})
            parts = [f"qualified for {LABELS.get(service.operator_skill, service.operator_skill).lower()}",
                     f"shift {operator.shift_start:%H:%M}-{operator.shift_end:%H:%M} covers the job", "not on leave", "free for the whole job"]
            if loc is not None and info.get("origin") is not None:
                parts.append(f"{info['km']} km (est.) from {info['origin'] if info['origin'] != 'depot' else 'the depot'}")
            reasons.append(f"{operator.name} chosen: " + "; ".join(parts))
        travel_mins = max([infos.get(("equipment", m.id), {}).get("minutes", 0) for m in machines] +
                          [infos.get(("operator", operator.id), {}).get("minutes", 0) if operator else 0])
        travel_km = max([infos.get(("equipment", m.id), {}).get("km", 0) for m in machines] or [0])
        warnings = []
        for d, why in skipped.items():
            warnings.append(f"{d:%a %d %b} skipped: {why}")
        if travel_mins >= 60:
            warnings.append(f"Estimated travel is about {travel_mins} min (straight-line estimate, not road routing).")
        if booking.needed_by and local_date(start) >= booking.needed_by - timedelta(days=1):
            warnings.append(f"Close to the needed-by deadline ({booking.needed_by:%d %b}).")
        late = (local_date(start) - booking.requested_date).days
        if late > 0:
            warnings.append(f"Scheduled {late} day{'s' if late != 1 else ''} after the requested date because earlier slots were not possible.")
        earlier = None
        if first_start is not None and first_start != start:
            fs_end = first_start + (end - start)
            blockers = self.explain_excluded(service, first_start, fs_end, loc, place, day_job)
            real = [b for b in blockers if b["code"] not in ("ranked_lower", "incompatible", "no_skill", "inactive")]
            if real:
                earlier = f"Earliest option {stamp(first_start)} was not possible: " + "; ".join(b["reason"] for b in real[:3])
        names = ", ".join(m.code for m in machines) + (f" + {operator.name}" if operator else "")
        summary = f"Scheduled {stamp(start)}-{hhmm(end)} with {names}."
        return dict(
            summary=summary,
            selected=dict(
                equipment=[dict(id=m.id, code=m.code, name=m.name, category=m.category,
                                role="tractor" if m.category == Category.TRACTOR else ("attachment" if tractors else "machine")) for m in machines],
                operator=dict(id=operator.id, name=operator.name) if operator else None,
            ),
            start=start.isoformat(), end=end.isoformat(),
            travel=dict(minutes=travel_mins, km=travel_km, estimate=True,
                        note="Estimate: straight-line distance at an average speed, not road routing." if loc is not None else
                        "No coordinates for this booking's field/village, so travel time was not applied."),
            queue=queue, reasons_selected=reasons,
            excluded=self.explain_excluded(service, start, end, loc, place, day_job, machines, operator, infos),
            earlier_slot_note=earlier, warnings=warnings, engine="greedy-v2",
        )

    # ---- the decision
    def decide(self, booking, fixed_start=None, queue=None):
        """Find the earliest slot (or check `fixed_start`). Never writes anything."""
        service = booking.service
        loc, place = booking_location(booking)
        day_job = service.billing_unit != Service.Unit.DAY
        duration = timedelta(hours=float(booking.estimated_duration_hours))
        if fixed_start:
            window_start, window_end = day_window(local_date(fixed_start))
            if fixed_start < self.now or fixed_start < window_start or (day_job and fixed_start + duration > window_end):
                return Decision(booking, False, (f"{stamp(fixed_start)} is outside working hours "
                                                 f"({settings.SCHEDULE_DAY_START_HOUR}:00-{settings.SCHEDULE_DAY_END_HOUR}:00) or in the past."),
                                explanation=dict(queue=queue, warnings=[], excluded=[]))
        starts = [fixed_start] if fixed_start else candidate_starts(booking, self.now)
        skipped, first_start = {}, None
        for start in starts:
            end = start + duration
            wx = self.weather_issue(booking, start)
            if wx:
                skipped.setdefault(local_date(start), wx.text.split("weather rule: ", 1)[-1])
                continue
            first_start = first_start or start
            slot = self.plan_slot(service, start, end, loc, place, day_job)
            if slot:
                machines, operator, infos = slot
                plan = Plan(start, end, machines, operator)
                expl = self.build_explanation(booking, plan, infos, loc, place, day_job, queue, first_start if not fixed_start else None, skipped)
                return Decision(booking, True, expl["summary"], plan, expl)
        return self.failure(booking, fixed_start, first_start, duration, loc, place, day_job, queue, skipped)

    def failure(self, booking, fixed_start, first_start, duration, loc, place, day_job, queue, skipped):
        service = booking.service
        message = None
        for category in service.required_categories:
            if not any(m.status == Equipment.Status.AVAILABLE and self.fleet_issue(m) is None for m in self.by_category.get(category, [])):
                total = len(self.by_category.get(category, []))
                broken = sum(1 for m in self.by_category.get(category, []) if m.status != Equipment.Status.AVAILABLE)
                message = (f"No {LABELS[category].lower()} is available for scheduling "
                           f"({total} in fleet, {broken} under maintenance or out of service"
                           f"{', rest not allocatable' if total - broken else ''}).")
                break
        if message is None and service.operator_skill:
            if not any(service.operator_skill in o.skills and o.is_active for o in self.operators):
                message = f"No active operator is qualified for {LABELS[service.operator_skill].lower()} work."
        first = max(booking.requested_date, timezone.localdate())
        if message is None and fixed_start:
            message = "The chosen time is not free for every required resource."
        if message is None and skipped and first_start is None:
            message = "Weather rules block every day in the search window: " + "; ".join(f"{d:%d %b}: {w}" for d, w in list(skipped.items())[:3])
        if message is None:
            names = ", ".join(LABELS[c].lower() for c in service.required_categories)
            deadline = f" before {booking.needed_by:%d %b}" if booking.needed_by else ""
            message = (f"No free slot{deadline} between {first:%d %b} and {(first + timedelta(days=settings.SCHEDULE_HORIZON_DAYS)):%d %b}: "
                       f"every matching {names}{' and qualified operator' if service.operator_skill else ''} is already booked, "
                       f"off shift, on leave, too far to reach in time or blocked by weather.")
        probe = fixed_start or first_start
        excluded = self.explain_excluded(service, probe, probe + duration, loc, place, day_job) if probe else []
        warnings = [f"{d:%a %d %b} skipped: {w}" for d, w in skipped.items()]
        return Decision(booking, False, message, None, dict(
            summary=message, queue=queue, excluded=excluded, warnings=warnings, reasons_selected=[], engine="greedy-v2",
            diagnosed_at=probe.isoformat() if probe else None))

    # ---- verification of a ready-made assignment (apply / validate-move / reschedule)
    def check_assignment(self, booking, start, end, machines, operator, require_future=True):
        """Return a list of Issue for a proposed (start, end, machines, operator). Empty list = valid."""
        service = booking.service
        loc, place = booking_location(booking)
        day_job = service.billing_unit != Service.Unit.DAY
        issues = []
        if require_future and start < self.now - timedelta(minutes=settings.SCHEDULE_SLOT_MINUTES):
            issues.append(Issue("past", f"{stamp(start)} is in the past"))
        ws, we = day_window(local_date(start))
        if day_job and (start < ws or end > we):
            issues.append(Issue("hours", f"The job must fit inside working hours {settings.SCHEDULE_DAY_START_HOUR}:00-{settings.SCHEDULE_DAY_END_HOUR}:00"))
        if booking.needed_by and local_date(start) > booking.needed_by:
            issues.append(Issue("deadline", f"Starts after the needed-by date {booking.needed_by:%d %b}"))
        wx = self.weather_issue(booking, start)
        if wx:
            issues.append(wx)
        if sorted(m.category for m in machines) != sorted(service.required_categories):
            issues.append(Issue("resources", "The machines chosen do not match what this service requires"))
        for m in machines:
            issue = self.equipment_issue(m, start, end, loc, place, day_job)
            if issue:
                issues.append(issue)
        if not self.compatible(machines):
            issues.append(Issue("incompatible", "The attachment is not listed as compatible with the chosen tractor"))
        if service.operator_skill:
            if operator is None:
                issues.append(Issue("no_operator", "This service needs an operator"))
            else:
                issue = self.operator_issue(operator, service.operator_skill, start, end, loc, place, day_job)
                if issue:
                    issues.append(issue)
        return issues


# ------------------------------------------------------------------ board helpers (travel buffer segments, conflicts)
def travel_segments(reservations):
    """
    For the dispatch board: a travel-buffer block ahead of each job, per resource, per day (ESTIMATE).
    `reservations` is an iterable of Reservation with booking/farmer/field preloaded.
    """
    by_key = defaultdict(list)
    for r in reservations:
        key = ("equipment", r.equipment_id) if r.equipment_id else ("operator", r.operator_id)
        by_key[key].append(r)
    segments = []
    for key, rows in by_key.items():
        rows.sort(key=lambda r: r.start)
        prev = None
        for r in rows:
            loc, place = booking_location(r.booking)
            same_day = prev is not None and local_date(prev.end) == local_date(r.start)
            if loc is None or r.booking.service.billing_unit == Service.Unit.DAY:
                prev = r
                continue
            if same_day:
                ploc, _ = booking_location(prev.booking)
                origin = prev.booking.reference
            else:
                ploc, origin = depot_point(), "depot"
            if ploc is not None:
                km = round(haversine_km(ploc, loc), 1)
                mins = travel_minutes_for(km)
                earliest = prev.end if same_day else day_window(local_date(r.start))[0]
                begin = max(earliest, r.start - timedelta(minutes=mins))
                if mins > 0 and begin < r.start:
                    segments.append(dict(resource_type=key[0], resource_id=key[1], booking=r.booking_id, start=begin.isoformat(),
                                         end=r.start.isoformat(), minutes=mins, km=km, origin=origin, estimate=True))
            prev = r
    return segments
