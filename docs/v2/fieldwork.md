# Field work: operator workspace, verified completion, fuel, offline sync

Answers the PDF scene "Stuck in the black soil": meter readings, area, finished-field photo and the farmer's confirmation on the phone, a bill that follows what was recorded, and every diesel fill noted against machine and job.

## Models (`backend/fieldwork`)
- `JobExecution` (OneToOne `booking.execution`): start/end, meter start/end, `actual_acres`, and four separate time figures: `engine_hours` (meter difference), `downtime_hours`, `productive_hours` (elapsed minus downtime), `billable_hours` (productive plus downtime a manager authorised). `approved_hours` / `approved_acres` are the manager's final figures (null until verified). Farmer confirmation (`farmer_confirmed`, name, time, `signature_data` PNG). Status: running, paused, completed, verified, disputed.
- `JobDowntime` (pauses, stuck, breakdown; `billable` false unless a manager decides), `JobPhoto` (field_start / field_end / other), `FuelLog`, `SyncOperation` (unique `op_id`).
- DB constraints: meter_end >= meter_start, positive acres/litres/price/total.

## Billing rule
Operator finishes -> farmer confirms -> `bookings.services.complete_booking` runs with `actual_quantity` = authorised quantity (hours: approved_hours else billable_hours; acres: approved_acres else recorded acres). It is idempotent, so repeated completion/confirmation/sync never creates a second invoice. Stuck time is non-billable by default. If the recorded area differs from the field's mapped/declared area by more than 15% (`FIELDWORK_RULES["acre_dispute_pct"]`), the job becomes `disputed` and is NOT billed until a manager verifies it (neutral message: "a manager needs to confirm the billable area"). Verification after billing re-bases the invoice (never below what was paid). Engine hours of the machine are added from the meter on completion.

## Endpoints (`/api/v1/`)
- Operator (own jobs only; other operators' jobs 404; no money fields): `GET fieldwork/jobs/`, `GET fieldwork/jobs/{id}/`, `POST .../{id}/start|pause|resume|downtime|fuel|breakdown|complete|confirm|photo/`.
- Offline: `POST fieldwork/sync/` batch `{operations:[{op_id,type,booking_id,timestamp,payload}]}` -> per-op `applied | conflict | rejected | failed`; replays return the stored result.
- Manager: `fieldwork/executions/` (list, retrieve, `POST {id}/verify/` with `downtime:[{id,billable}]`, `approved_hours`, `approved_acres`, `accept: recorded|declared`, `note`), `fieldwork/sync-conflicts/` (+ `resolve`), `fuel-logs/` (list, create, `summary/`, `flagged/`, `{id}/review/`).
- Breakdown calls `fleet.services.report_breakdown(...)`; if that module is missing the API answers 503 `breakdown_unavailable`.

## Fuel review rules (all in `fieldwork/rules.py`, overridable via `FIELDWORK_RULES`)
Consumption = litres in a fill / engine hours since the previous fill (needs meter readings; assumes fill-to-full). Flags: litres/hour more than 40% above the machine's own median (needs 3+ readings); two fills within 24 h with under 1 engine hour between. Flags say "For review" and show the rule; a manager can mark "looked into" or "follow-up". They are indicators, never accusations. Default diesel price (`fuel_default_price`) is only used when no price is entered and the machine has no earlier fill: set your local price.

## Offline PWA
`public/manifest.webmanifest`, `public/sw.js` (hand written): app shell network-first with cache fallback; the only API response cached is the operator's own job list (`/fieldwork/jobs/?u=<userId>`); never manager/finance data. IndexedDB (Dexie) database `kf_field_<userId>`: cached jobs + queue `{op_id, type, booking_id, timestamp, payload, status pending|syncing|synced|failed|conflict, retries, last_error}`. Every action (online too) goes through the queue and the idempotent sync endpoint. Photos are compressed (1280 px JPEG) and stored as text inside queue items (max 30 waiting). Logout deletes the user's database and API cache; opening the workspace as another user purges other users' databases. Failed/conflict entries stay visible with Retry / Remove (confirmed) - nothing is dropped silently.

### Offline demo (Chrome)
1. Sign in as `operator1` / `Krishi@123`, open `/operator`, reload once so the service worker caches the app.
2. DevTools -> Network -> throttling "Offline". The header turns amber "Offline".
3. Open a job, enter the hour meter, add a photo, Start job; Pause/Resume, Fuel, then Complete job (meter, acres, photo) and let the farmer sign. The Sync tab shows the queued entries; reloading the page still works.
4. Set throttling back to "No throttling": entries sync automatically (or press Sync now); the invoice appears in Billing.
5. Conflict demo: while offline, have the manager complete/verify the same job; the phone entry is shown as "Needs review" and listed at `fieldwork/sync-conflicts/`.

## Demo data
`python manage.py seed_fieldwork` (after `seed_demo`; idempotent). SYNTHETIC: executions for demo jobs whose hours/acres reproduce the existing invoice quantities, machine hour meters re-based per machine, fuel history per machine, two fills flagged for review, two finished acre jobs awaiting manager review, two running jobs.

## Limitations
No manager screen yet for verifying disputed jobs or sync conflicts (API only; use Swagger). Service-worker cache needs one prior online visit. Hour-meter continuity across jobs is not enforced. Fuel analysis is only as good as the meter readings entered. Photos taken offline are limited by browser storage quota.
