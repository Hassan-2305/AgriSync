# Scheduler Guide

> **Phase-1 guide.** This describes the original scheduler (`scheduler.py`) as built in Phase 1. The current engine (explainable Autopilot, preview/apply, fair queue with urgency and aging, travel estimates, reschedule) is documented in [`SCHEDULING_ENGINE.md`](SCHEDULING_ENGINE.md); where the two differ, the new document is correct.

File: `backend/scheduling/scheduler.py` (rules) · `backend/scheduling/models.py` (`Reservation` + DB constraints).
It is an **explainable greedy heuristic**, not a global optimiser. It never claims the best possible plan, only the
earliest feasible one for each booking in first-come-first-served order.

## 1. Plain English
For each pending booking (oldest first) we walk forward through time in 30-minute steps, starting at the requested
date. At each start time we ask: *is every machine this service needs free for the whole job, is a tractor that is
compatible with the attachment free, and is a qualified operator on shift and free?* The first start time where the answer
is yes wins. We then write all the reservations and flip the booking to **Scheduled** in one database transaction.
If nothing fits before the horizon / deadline, nothing is written, the booking stays **Pending** and we return a
plain-English reason.

## 2. Pseudocode
```
allocate_booking(booking):
  BEGIN TRANSACTION
    lock booking row; must be PENDING
    lock candidate machines (by id) then operators (by id)          # concurrency protection #1
    machines = AVAILABLE machines of each category the service needs
    operators = active operators (only if service needs one)
    busy = all reservations in the search window                   # one query, AFTER taking locks
    for start in candidate_starts(booking):                        # earliest first
        end = start + duration
        plan = plan_for_slot(...)
        if plan: write Reservation rows; booking -> SCHEDULED; return success
    return failure(explain_failure(...))                           # nothing written
  COMMIT   (IntegrityError from the exclusion constraint -> 409 "try again")   # protection #2

plan_for_slot(service, start, end):
  backtracking over required categories (e.g. [tractor, seed_drill]):
      for machine in free machines of that category, best rank first:
          if compatible with machines chosen so far: recurse
  operator = best-ranked operator who: has the skill AND shift covers [start,end] AND is free
```

## 3. Actual walkthrough (matches the code)
1. `bookings/views.py::BookingViewSet.schedule` -> `scheduler.allocate_booking(booking, fixed_start)`; batch: `AutoAllocateView` -> `allocate_pending_bookings()`.
2. `candidate_starts()` yields starts from `max(requested_date, today)` to `+SCHEDULE_HORIZON_DAYS` (or `needed_by`, whichever is sooner), inside `06:00-18:00` (settings), never in the past, never before `preferred_time` on the requested day.
3. `load_busy_map()` reads every reservation in range into `{("equipment", id): [(start,end)...]}`.
4. `plan_for_slot()` + `_compatible()` choose machines and operator; `is_free()` uses `overlaps(a_start,a_end,b_start,b_end) = a_start < b_end and b_start < a_end`.
5. `_save_plan()` bulk-creates one `Reservation` per resource and updates the booking.

## 4. Hard constraints (never violated)
- Machine `status == available` (maintenance / out of service are excluded).
- Every category in `Service.required_categories` is reserved together.
- Attachment <-> tractor compatibility (`Equipment.compatible_tractors`) - empty means *no* tractor fits.
- Operator: active, has `Service.operator_skill`, whole job inside `shift_start..shift_end`, no overlapping job.
- No overlap per machine / per operator (half-open `[start, end)`), enforced in Python **and** by PostgreSQL.
- Within working window, not in the past, within horizon and the booking's `needed_by` deadline.
- A job must fit in one working day (12 h) - checked at booking creation (`bookings/services.py::compute_pricing`).

## 5. Soft preferences
- Earliest feasible start.
- `resource_rank()`: least-booked machine/operator first, then lowest code - spreads wear and workload.
- `preferred_time` on the requested date.

## 6. Complexity
Let S = candidate slots (<= ~24 per day x 15 days = 360), C = required categories (<= 2), M = machines per category (<= ~8), O = operators (~10), R = reservations on one resource in the window.
Per slot: `O(C*M*R + O*R)` for the search (tiny backtracking, depth <= 2) -> worst case `O(S * (C*M + O) * R)` in memory, plus **one** DB query for the busy map and one bulk insert. A batch of B bookings is `B` times that, run sequentially.

## 7. Example - success
Pending: Seed Drill, 6 acres (2 acres/h -> 3 h), requested tomorrow. TR-06 + SD-05 + Ramesh are free from 06:00 ->
`Scheduled Sun 20 Dec, 06:00 with TR-06, SD-05 + Ramesh Patidar.` Three `Reservation` rows (09:00 end).

## 8. Example - failure
Combine Harvester, 15 acres, needed by tomorrow. HC-02 is in maintenance, HC-01 is booked 06:00-18:00 today and tomorrow ->
HTTP 409 `no_capacity`: *"No free slot before 20 Dec between 19 Dec and 02 Jan: every matching combine harvester and qualified operator is already booked or off shift."* Booking remains Pending.

## 9. Concurrency protection
1. **Row locks**: `_lock_resources()` does `SELECT ... FOR UPDATE` on machines (by id) then operators (by id) - always the same order, so no deadlocks. A concurrent allocation waits, then re-reads reservations and sees ours.
2. **Exclusion constraints** (`no_equipment_double_booking`, `no_operator_double_booking`):
   `EXCLUDE USING gist (equipment WITH =, tstzrange(start, end, '[)') WITH &&)`. Needs the `btree_gist` extension (created in `scheduling/migrations/0001_initial.py`). Even a raw SQL insert cannot double-book.
3. Test: `scheduling/tests.py::ConcurrentAllocationTests` (4 real threads vs PostgreSQL) and `test_database_rejects_overlapping_reservations_even_if_code_is_bypassed`.

## 10. Known limitations
- Greedy: an early booking may take a resource a later, tighter booking needed; no re-optimisation.
- Single-day jobs only; no travel time between villages (`Village.distance_km` exists but is unused); no weather; no breakdown recovery (Phase 2).
- Operators are locked table-wide during allocation (fine at this scale, serialises operator-using allocations).
- Reservations on a machine later set to maintenance are flagged in the UI/dashboard but not auto-moved.

## 11. How to change the rules (live review cheat-sheet)
- **Priority among machines/operators**: edit `resource_rank()`.
- **Queue order**: edit the `order_by` in `allocate_pending_bookings()` (e.g. `order_by("requested_date", "created_at")` or by village).
- **Working hours / horizon / slot size**: `.env` -> `SCHEDULE_DAY_START_HOUR`, `SCHEDULE_DAY_END_HOUR`, `SCHEDULE_HORIZON_DAYS`, `SCHEDULE_SLOT_MINUTES`.
- **Which times are tried**: `candidate_starts()`.
- **New required resource**: change the service's `required_categories` in admin.
