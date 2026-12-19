# Scenario simulator

Manager-only screen at `/simulator`. It runs the **real** business code (scheduler, recovery engine, tool settlement, field-work verification, invoicing, payments) on six demo scenarios and stores the result. Everything is labelled SIMULATED in the API (`simulated: true`, `banner`) and the UI (sticky banner, badges). No outcome, percentage or amount is typed in: the narrative, metrics and tables are computed from the engines' own return values.

## How isolation works
1. A `SimulationRun` row is created first (status running).
2. The scenario runs inside `transaction.atomic()` holding a Postgres advisory lock (so two runs never overlap), then a private exception is raised so PostgreSQL discards every row written. Only the stored result survives.
3. Inside the transaction the live calendar (reservations, leave) is hidden so the run starts from an empty calendar; the real fleet, operators, services, prices and settings are used as they are.
4. Before and after, row counts of 24 tables and a status/engine-hours digest of the equipment are compared; the comparison is stored in `run.isolation` and shown on screen. Tests assert it is identical for all six scenarios.
5. The clock is fixed at 10:00 today for the running thread only (`timezone.now` patched), and weather restrictions are switched off inside the run so no forecast is fetched.

## Scenarios (`POST /api/v1/simulator/run/`)
- **monsoon_surge** - simulated rainfall via `weather` (rule + manager confirmation), 20 seed-drilling requests, 2 operators on leave, 5 days. Real `preview_plan`/`apply_plan`. Reports demand, capacity ceiling, fair queue with reasons, unresolved requests, waits, utilisation, travel, strict-FCFS and nobody-on-leave counterfactuals, a manual first-come-first-served baseline, and the "critical request without justification" analysis.
- **machine_breakdown** - combine harvester fails with one job running and others booked. Real `report_breakdown`, `build_proposal`, `approve_proposal` (bills the finished part, books a continuation). Toggle: assume the other combine is serviceable.
- **operator_shortage** - the operators holding the most scheduled hours become unavailable; each affected job is re-decided by the engine (`Context.decide`, same time first, then the next feasible slot) and moved with `reschedule_booking`.
- **damaged_overdue_tool** - battery sprayer N days late with damage through `toolrental` checkout/return/preview/settle (policy, rate and deposit are the live ones).
- **field_work_dispute** - 12 bigha at the district factor vs mapped boundary vs recorded acres; job held for review, manager verifies, invoice built by the real path; a second job shows 1 h stuck time excluded from billable hours.
- **harvest_payments** - jobs completed and invoiced, partial payments through `record_farmer_payment`, ledgers, village dues (difference of `khata.village_dues()` before/after), machine revenue contribution.

Other endpoints (all `IsManager`): `GET scenarios/` (catalogue with parameters), `GET runs/`, `GET runs/{id}/`, `DELETE runs/{id}/`, `POST reset/` (deletes all stored runs). Parameters are validated and clamped server side. Seeds are deterministic: same seed and inputs give the same result (references like BK-00123 differ because database ID counters do not roll back).

## Honest limits
- ID sequences advance on every run, and fleet/setting rows are locked briefly while a run executes. A run takes about 0.1-1.5 s.
- A run hides the live calendar inside its transaction; live availability is therefore not reflected in the simulated plan.
- Scenario inputs (farmers, villages used, loads) are generated from the seed, not copied from real customers. Setup of in-progress or past jobs is written directly, and labelled in the assumptions.
- The scheduling engine does not validate the justification text of urgent requests: a critical request without a reason still moves up the queue (shown in the cousin analysis). Only the config toggle and the aging rule limit it.
- Travel and distances are straight-line estimates. The manual baseline is a simple first-come-first-served routine on the same data, not a measurement of any real dispatcher.
- Recovery estimates the done quantity of an in-progress job from elapsed time when no field record exists (stated in the result).
- Machine contribution is revenue split by reserved machine, not profit (no fuel, wages or repairs).
- Payments are recorded only; nothing is sent to a bank, SMS or WhatsApp. Farmer messages are drafts.
- If a required service or village coordinates are missing, the run fails with a message and is stored as failed.

Tests: `docker compose exec -T -e POSTGRES_DB=kf_sim backend python manage.py test simulator`.
