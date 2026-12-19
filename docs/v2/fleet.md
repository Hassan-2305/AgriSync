# Fleet health and breakdown recovery (apps `fleet`, `equipment`)

All demo data (`manage.py seed_fleet`) is synthetic. Run `seed_demo` first.

## What it does
- **Preventive maintenance.** Equipment gained `manufacturer, model, last_service_date, last_service_hours, service_interval_hours, mandatory_service_block, service_block_margin_hours, condition`, and statuses `breakdown`, `under_repair`. `next_service_hours` stays the single "due at" figure (= last + interval when both set).
- **Computed status** (`fleet.services.maintenance_status`, never stored) from actual engine hours: `healthy`, `service_approaching` (remaining <= max(50 h, 10% of interval); env `FLEET_SERVICE_WARNING_HOURS/_PERCENT`), `service_due` (0 to 5 h past; `FLEET_SERVICE_DUE_GRACE_HOURS`), `service_overdue`, `breakdown`, `under_repair` (also used for the older `maintenance` status), `out_of_service`.
- **Allocation gate** `fleet.services.is_allocatable(equipment) -> (bool, reason)`: False when status is not `available`, or when `mandatory_service_block` is on and the machine is more than `service_block_margin_hours` (default 25) past its service point.
- **Work orders** (`MaintenanceOrder` + part lines): open / awaiting_parts / in_repair / completed / cancelled. Completing consumes parts atomically (all or nothing), records cost, restores availability; a *preventive* order also resets `last_service_hours/date` to the current engine hours. Starting a repair with a short part moves the order to `awaiting_parts` (machine stays down).
- **Spare parts**: `SparePart`, `StockMovement` (signed; `in/consume/adjust`). Stock can never go negative (service check, `select_for_update`, and DB CheckConstraint). `repair_blocked_by_parts(order)` lists missing parts and drives the "Repair delayed: waiting for part X" banner.
- **Breakdown incident** `fleet.services.report_breakdown(equipment_id, reported_by, description, severity, lat, lon, photo, booking_id)` -> `BreakdownResult` (unpacks as `incident, affected`; `affected` = list of `{"booking", "reservation", "phase": "active"|"upcoming"}`). Marks the machine `breakdown`, creates the incident and a breakdown work order. Idempotent: a second report on a machine with an open incident returns the existing one (`created=False`). The scheduler already excludes non-`available` machines (tested).
- **Recovery engine** (`fleet/recovery.py`): `build_proposal(incident)` searches, per affected booking, (1) same slot with only the broken machine swapped, (2) same slot full re-plan via `scheduling.scheduler.plan_for_slot`, (3) later slots up to the needed-by date / scheduling horizon. Candidates are filtered by `is_allocatable`, tractor/attachment compatibility, operator skill/shift. It stores a `RecoveryProposal` + `RecoveryItem`s with original and replacement assignment, delay, plain-English reasons per rejected candidate, and draft farmer messages. **A proposal never writes reservations or bookings.**
- **Approve** (`approve_proposal`, managers): one transaction, machines then operators locked in id order, every item re-validated against live data; failures are reported per item (`apply_status=failed` + reason) and left unchanged, DB exclusion constraints stay the last guard.
- **In-progress jobs**: done quantity comes from `booking.execution` (if the field-ops app provides `verified_quantity/recorded_quantity/...`), else `booking.actual_quantity`, else an *estimate from elapsed run time* (labelled as such), or a manager override. On approval the original booking is completed at the done quantity (billed through `bookings.services.complete_booking`), its reservation rows are kept as history (cut to "now"), and the remainder becomes a linked continuation booking (`Continuation of BK-...` in notes; `RecoveryItem.continuation_booking`).
- **Waiting farmers**: draft text per farmer (`waiting_farmers`). Nothing is sent: there is no SMS/WhatsApp integration.

## Endpoints (`/api/v1/fleet/...`)
`health/` (managers), `timeline/?equipment=`, `work-orders/` (+ `start-repair`, `complete`, `cancel`), `spare-parts/` (+ `low-stock`, `add-stock`, `consume`, `adjust`), `stock-movements/`, `incidents/` (POST = report; `recovery-proposal` GET/POST, `set-status`, `resolve`), `recovery-proposals/` (+ `approve`, `reject`). Equipment API additionally returns `maintenance_status`, `allocatable`, `allocatable_reason`.
Permissions: operators may only POST an incident for a machine on their own live job and list their own reports; all approval, resolution, work-order and parts endpoints are manager-only.

## Demo
1. Fleet health: HC-02 shows the harvest-season story (snapped belt, 85 h past service, spare belt set out of stock) and the "repair delayed" banner.
2. Report a breakdown on a booked tractor (Report breakdown) -> Breakdown recovery tab: affected bookings, before/after, reasons, delays, draft farmer messages -> Approve.
3. Add stock for the missing belt set (Spare parts) -> banner disappears -> resolve the work order.

## Limitations
- Greedy search per booking in priority order (active first, then urgency, then start); not a global optimiser.
- Travel time between jobs and weather are not considered by recovery.
- Preventive "start repair" does not auto-move bookings off the machine; use the breakdown flow for that.
- The in-progress done quantity may be an elapsed-time estimate when no field record exists (shown with a warning; editable before approval).
- Parts promised to other open orders are not netted off the shelf count.
- Notifications are drafts only.
