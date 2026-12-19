# Scheduling Engine (KrishiFlow Autopilot, engine "greedy-v2")

Code: `backend/scheduling/engine.py` (rules, queue, explanations), `scheduler.py` (transactions: allocate, preview, apply, move),
`autopilot.py` (recommendations), `models.py` (`Reservation` + DB constraints, `OperatorLeave`, `SchedulingConfig`, `SchedulePlan`).
Phase-1 background is in `SCHEDULER_GUIDE.md`; this document describes what the code does now.

It is an **explainable greedy heuristic**, not a global optimiser and not AI. Bookings are taken one at a time in queue order; each
gets the earliest start time at which every hard constraint holds; among the feasible machines/operators, a weighted score picks the winner.
It never claims the plan is optimal.

## 1. Hard constraints (never overridden by urgency or weights)
Checked in `Context.equipment_issue`, `Context.operator_issue`, `Context.decide` / `check_assignment`:

1. Machine `status == available` (maintenance, breakdown, under repair, out of service are excluded).
2. `fleet.services.is_allocatable(machine)`: e.g. mandatory-service block when a machine is more than the margin past its service point. If the fleet module is missing or errors, the machine is allowed (logged).
3. No overlapping reservation for the machine or operator (half-open intervals `[start, end)`; also enforced by PostgreSQL).
4. Tractor/attachment compatibility is explicit (`Equipment.compatible_tractors`).
5. Operator: active, has the service's skill, shift covers the whole job, not on `OperatorLeave`, not on another job.
6. Travel buffer (when `travel_buffer_enabled`): between two jobs of the same machine/operator on the same day, the resource must be able to reach the next field (estimated minutes) in time; the first job of a day starts from the depot at the opening hour. Checked backwards (from the previous job) and forwards (to the next job).
7. Requested date, preferred time, `needed_by` deadline, working hours (`SCHEDULE_DAY_START_HOUR`..`SCHEDULE_DAY_END_HOUR`, default 06-18), horizon (`SCHEDULE_HORIZON_DAYS`, default 14), never in the past. Slots are `SCHEDULE_SLOT_MINUTES` (30) apart. A job must fit inside one working day; per-day services (small tools) only need a start inside the window.
8. Weather: `weather.services.date_is_restricted(village_id, day)`; blocks only if a manager turned weather restrictions on. A failure there is logged and treated as "not restricted".

## 2. Preferences and weights (`SchedulingConfig`, single row id=1)
Only options that passed every hard rule are ranked. Score (lower wins; ties broken by code/name):

```
score = weight_load   * jobs_already_held_by_resource
      + weight_travel * estimated_km_to_reach_job
      + weight_idle   * idle_hours_before_job_same_day
      - weight_group  * (1 if continuing right after a job in the same village, within 1 h)
```
Defaults: load 1.0, travel 0.5, idle 0.5, group 2.0. Other fields: `travel_buffer_enabled` (True), `urgency_enabled` (True), `aging_hours` (72; 0 = off).
Edit in Django admin, `PATCH /api/v1/scheduling/config/`, or the sliders icon on the Dispatch page. A preview stores a snapshot of the config.
For multi-machine services (tractor + seed drill) the engine searches machine combinations depth-first in rank order and keeps the first compatible set; the operator is the lowest-score qualified, free operator.

## 3. Fair queue (`engine.queue_order`)
1. Base order: first come, first served by `created_at` (then id). `fair_position` is this order.
2. If urgency is enabled, bookings are sorted by effective urgency (2 critical, 1 high, 0 normal) first, then arrival.
3. **Urgency only counts when a reason is recorded.** `urgency_reason` empty -> treated as normal, and the queue reason says so ("requested without a recorded reason, so it was treated as normal priority"). The text of the reason is not validated beyond being non-empty.
4. **Aging (anti-starvation):** if `aging_hours` > 0, a request below critical that has waited that long gains one level (even if it had no reason), and the reason string says so.
5. Each queue entry carries `position`, `fair_position`, `effective_urgency`, `aged` and a human sentence ("served ahead of N earlier-arriving requests", "first come, first served: arrived number K of M"). The UI fair-queue panel shows these.

Urgency changes only the order in which bookings are *offered* resources; it can never bypass a hard constraint.

## 4. Travel estimate
`haversine_km(a, b)` (great-circle, R = 6371.0088 km); minutes = `ceil(km / TRAVEL_SPEED_KMPH * 60)` (default 25 km/h). Location = field lat/lon, else the village centre, else unknown (travel skipped, and the explanation says so).
Origin = the previous job on that resource that day (its location), else the depot (`DEPOT_LAT/LON`). It is always labelled an estimate: straight-line, not road routing; machines are assumed to return to the depot overnight.

## 5. Explanation generation (`Context.build_explanation`)
Built from the same checks that made the decision, not from templates detached from the data:
`summary`, `selected` (machines with roles, operator), `start/end`, `travel{minutes, km, estimate}`, `queue{...}`, `reasons_selected[]`
(per chosen resource: compatibility, no overlap, km from origin, "best-ranked of N in service"), `excluded[]` (each other candidate with a code: `booked`, `maintenance`, `service_overdue`, `incompatible`, `no_skill`, `on_leave`, `off_shift`, `inactive`, `travel`, `weather`, `ranked_lower` and the score comparison), `earlier_slot_note` (why the earliest slot was not possible), `warnings[]` (skipped weather days, long travel, near deadline, scheduled after requested date). Failures return a diagnosed message (no machine available, no qualified operator, no free slot before the deadline, weather blocks every day).

## 6. Preview, apply and re-validation
- `preview_plan` (`POST scheduling/preview/`): loads one `Context` snapshot (few queries) and decides the pending queue in memory in queue order; each decision is overlaid (`Context.commit`) so later bookings see earlier ones. Writes **no reservations**; stores a `SchedulePlan` (items, explanations, summary, config snapshot).
- `apply_plan` (`POST scheduling/apply/`): one `transaction.atomic()`; locks the plan row, the bookings (by id), then all machines and operators (`select_for_update`, id order); re-validates every item with `check_assignment` against the current state; writes only what still fits (each inside a savepoint; an `IntegrityError` from the exclusion constraints is reported as "another reservation took it first"); reports `applied` and `failed` with reasons; a plan can be applied once (`plan_not_open`). Nothing is silently re-planned.
- `allocate_booking` / `allocate_pending_bookings`: the direct (non-preview) path; each booking in its own transaction with the bookings row locked and the resources locked.

## 7. Reschedule and validate-move
`validate_move` (dry run) and `reschedule_booking` take `{booking, start?, equipment_ids?, operator_id?}` for **scheduled** bookings only. The booking's own reservations are hidden from the context (`exclude_booking_ids`) and the proposed assignment goes through `check_assignment`; on approval the old reservations are replaced atomically. In-progress/completed work is never moved. The Dispatch drag-and-drop and the "Reschedule..." button call validate first and show the issues.
`autopilot.recommendations()` (`GET scheduling/autopilot/`) is computed live: blocked requests, urgent requests with their earliest slot, and breakdown/leave conflicts with a suggested move that can be applied.

## 8. Concurrency and safety
- Row locks in id order (bookings -> machines -> operators) avoid deadlocks between two managers allocating at once.
- PostgreSQL exclusion constraints `no_equipment_double_booking` and `no_operator_double_booking` (`tstzrange(start, end, '[)') WITH &&` plus the resource id, via `btree_gist`) are the last line of defence even if code is bypassed.
- Check constraints: exactly one resource per reservation row; `start < end`.
- The simulator runs the same engine inside a rolled-back transaction (see `ARCHITECTURE.md`).

## 9. Complexity
Per booking: candidate start slots (days x slots/day, at most 14 x ~24 for hourly jobs) x categories x resources, each check scanning that resource's busy list for the window. With the demo fleet (roughly two dozen machines plus small tools, 10 operators) a preview of 20 requests runs in the scenario tests and the simulator (a run takes about 0.1-1.5 s per `docs/v2/simulator.md`); it is not tuned for hundreds of simultaneous requests and has no benchmark in the docs. Overall roughly O(B x S x R x J) for B bookings, S slots, R resources, J reservations per resource.

## 10. Limitations
Greedy (earliest feasible) not optimal; one request can take a slot a later request needed more. No multi-day machine jobs. Travel is a straight-line estimate and machines are assumed to return to the depot overnight. Breakdown windows come from equipment status, not dated maintenance windows. Stored explanations exist for previews/new allocations only. Drag-and-drop needs a mouse. Recovery (`fleet/recovery.py`) does not consider travel time or weather. Urgency reason text is not validated for substance. No benchmark beyond the demo dataset.

## 11. "Change it live" cheat-sheet
| Want to... | Edit |
|---|---|
| Make travel matter more / less | `SchedulingConfig.weight_travel` (admin, `PATCH /scheduling/config/`, or Dispatch sliders) |
| Spread work evenly across machines | raise `weight_load` |
| Cluster jobs in one village | raise `weight_group` |
| Turn the queue back to strict first-come-first-served | set `urgency_enabled = False` |
| Change when old requests get promoted | `aging_hours` (0 turns aging off) |
| Disable travel buffer | `travel_buffer_enabled = False` |
| Change queue ordering code | `engine.py::queue_order` (`effective()` and the `sorted(...)` key) |
| Change which candidates win | `engine.py::Context.score` (formula) and `plan_slot` (selection) |
| Working hours / horizon / slot length / travel speed / depot | env `SCHEDULE_*`, `TRAVEL_SPEED_KMPH`, `DEPOT_*` in `.env` (restart backend) |
| See the decision for one booking | `POST bookings/{id}/schedule/` returns `explanation`; or Preview on Dispatch |
