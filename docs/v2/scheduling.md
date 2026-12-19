# Scheduling - KrishiFlow Autopilot (engine v2)

Explainable, constraint-aware GREEDY allocator (`backend/scheduling/engine.py`). Bookings are taken one at a time in
queue order; each gets the earliest slot where every hard rule holds. It is NOT a global optimiser.

## Hard constraints (never overridden by urgency or weights)
Machine status available; `fleet.services.is_allocatable` (optional hook, missing = allowed); no overlap (+ DB exclusion
constraints); explicit tractor/attachment compatibility; operator active + skill + shift + not on leave (`OperatorLeave`);
travel buffer between two jobs of the same machine/operator on the same day (first job starts from the depot);
requested date / preferred time / needed_by / working hours; weather via `weather.services.date_is_restricted` (optional hook).
Travel time = haversine km / `TRAVEL_SPEED_KMPH`, ALWAYS an estimate (not road routing). Field lat/lon, else village lat/lon, else skipped.

## Preferences (rank only options that passed the hard rules)
Single editable row `SchedulingConfig` (admin or `PATCH /scheduling/config/`, also the sliders icon on the Dispatch page):
load balance, travel km, idle hours, same-village grouping weights; urgency on/off; anti-starvation `aging_hours`
(a waiting request gains one urgency level). Queue = FCFS by created_at; urgency 2/1/0 first when enabled, with the reason shown.

## Models
`OperatorLeave`, `SchedulingConfig` (singleton), `SchedulePlan` (stored preview: items + explanations + apply result).

## Endpoints (`/api/v1/`, manager only unless noted)
- `POST bookings/{id}/schedule/` (existing; now also returns `explanation`), `POST scheduling/auto-allocate/` (existing, urgency-aware)
- `POST scheduling/preview/ {booking_ids?}` writes NO reservations; returns plan id + per-item explanation
- `POST scheduling/apply/ {plan_id, booking_ids?}` one transaction, locks bookings/machines/operators in id order, re-validates every
  item with the same checks, writes what still fits, reports the rest in `result.failed`. A plan can be applied once.
- `POST scheduling/validate-move/` (dry run) and `POST scheduling/reschedule/` `{booking, start?, equipment_ids?, operator_id?}`:
  scheduled bookings only; frees old and creates new reservations atomically; in-progress/completed work is never moved.
- `GET scheduling/board/?date_from&date_to` reservations + travel segments + leave + fair queue + conflicts (operators get only their own jobs)
- `GET scheduling/autopilot/` recommendations computed from live data (blocked requests, urgent work, breakdown/leave conflicts with a suggested move)
- `scheduling/leaves/` CRUD, `scheduling/config/` GET/PATCH. `GET scheduling/reservations/` now restricts operators to their own jobs.

## Explanation payload
`selected`, `start/end`, `travel{minutes,km,estimate}`, `queue{position,fair_position,reason}`, `reasons_selected[]`,
`excluded[]` (per candidate: booked, maintenance, service_overdue, incompatible, no_skill, on_leave, off_shift, travel, weather, ranked_lower),
`earlier_slot_note`, `warnings[]`. All strings are generated from the same checks that made the decision.

## UI (`/scheduling`, "Dispatch")
Resource Gantt (day/week), category groups, hatched maintenance, leave blocks, estimated-travel segments, now line, conflict marks,
filters (group/village/operator dim), fair-queue panel, Autopilot recommendations, preview -> review (expandable reasons) -> approve & apply
(shows items that no longer fit), job drawer, drag a scheduled block to another time/machine (backend validates in a dialog first; the
"Reschedule..." button in the job drawer is the touch/keyboard path), leave and preferences dialogs.

## Demo
`python manage.py seed_scheduling` (synthetic leaves relative to today, run after seed_demo). Open Dispatch: Autopilot flags a booking whose
operator is on leave and suggests a move; "Preview Autopilot plan" shows reasons; approve.

## Limitations
Greedy (earliest feasible), not optimal; no multi-day machine jobs; travel is straight-line estimate; machines are assumed to return to the
depot overnight; breakdown windows come only from equipment status (no dated maintenance windows); stored explanation exists for
previews/new allocations only (not reconstructed for older bookings); drag-and-drop needs a mouse (touch uses the drawer button).
