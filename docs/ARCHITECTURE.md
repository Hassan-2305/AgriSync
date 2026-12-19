# Architecture (KrishiFlow 2.0)

Backend: Django 5.2 + DRF + SimpleJWT + drf-spectacular on PostgreSQL 16. Frontend: React (Vite, Tailwind, Recharts, Leaflet, Dexie). Docker Compose runs `db`, `backend` (dev server, hot reload) and `frontend` (Vite dev server). This is a development setup; see "What would change for production".

## 1. Apps and responsibilities
| App (`backend/`) | Responsibility | Key models |
|---|---|---|
| `accounts` | JWT login, roles (`manager`, `operator`), role permission classes | `User` |
| `farmers` | Villages, land units, farmers (soft delete) | `Village`, `LandUnit`, `Farmer` |
| `equipment` | Machines (maintenance fields), operators (skills, shifts) | `Equipment`, `Operator` |
| `bookings` | Service price list, booking lifecycle and pricing (business writes go through `services.py`) | `Service`, `Booking` |
| `scheduling` | Autopilot engine, reservations, leave, config, stored previews | `Reservation`, `OperatorLeave`, `SchedulingConfig`, `SchedulePlan` |
| `crm` | Fields (acres snapshot), request inbox, groups and group rates, Hindi/English drafts, farmer profile | `FarmField`, `BookingRequest`, `FarmerGroup`, `GroupRate`, `DistrictLandUnit` |
| `weather` | Open-Meteo cache, sowing rules, manager readiness confirmation, simulated rain | `WeatherRule`, `VillageWeather`, `FieldReadiness`, `WeatherSimulation` |
| `geo` | Field polygon validation/area, map overview, travel estimate (no models) | - |
| `fieldwork` | Verified job execution, downtime, photos, fuel, offline sync endpoint | `JobExecution`, `JobDowntime`, `JobPhoto`, `FuelLog`, `SyncOperation` |
| `fleet` | Maintenance status, work orders, spare parts, breakdown incident and recovery proposals | `MaintenanceOrder`, `SparePart`, `StockMovement`, `BreakdownIncident`, `RecoveryProposal` |
| `toolrental` | Small-tool checkout/return, settlement engine, deposit ledger | `ToolUnit`, `ToolRental`, `DepositLedger`, `ToolPolicy` |
| `finance` | Invoices, payments, Digital Khata, wages, EMIs, subsidy tracker | `Invoice`, `Payment`, `InvoiceLine`, `CreditNote`, `WageEntry`, `EmiPayment`, `SubsidyClaim` |
| `analytics` | Profitability, reports, CSV export, Action centre (alerts computed on request) | `AlertState` |
| `dashboard` | Owner KPIs for today / week / month / season / custom | - |
| `simulator` | Six rolled-back scenarios on the real engines | `SimulationRun` |
| `search` | Role-scoped global search | - |
| `config` | Settings, URL root, exception handler, management commands (`seed_all`, `seed_scale`, `check_demo_consistency`) | - |

Each feature app owns its `urls.py`; `config/api_urls.py` mounts them under `/api/v1/`. Apps talk through small service functions and optional hooks (for example the engine calls `fleet.services.is_allocatable` and `weather.services.date_is_restricted`, and treats a missing module as "allowed"), so one app failing does not stop dispatch.

## 2. Diagram
```mermaid
flowchart LR
  subgraph Browser
    M[Manager UI /] --- P[Operator PWA /operator<br/>Service worker + IndexedDB queue]
  end
  M -->|JWT, /api/v1| API
  P -->|POST fieldwork/sync| API
  subgraph Django
    API[DRF views + permissions] --> SVC[services.py per app]
    SVC --> ENG[scheduling engine]
    SVC --> FIN[finance / khata]
    SVC --> FLT[fleet recovery]
    SIM[simulator] -.runs real code, then rolls back.-> ENG
    SIM -.-> FLT
    SIM -.-> FIN
  end
  SVC --> DB[(PostgreSQL 16<br/>exclusion + check constraints)]
  SVC -->|forecast, cached| OM[Open-Meteo]
  M -->|tiles| OSM[OpenStreetMap]
```

## 3. Request flow
Browser -> Vite dev server (proxies `/api` to the backend) -> DRF view -> permission class -> serializer validation -> app `services.py` (inside `transaction.atomic()` for multi-table writes) -> ORM -> PostgreSQL. Errors go through `config/exceptions.py` (business rules return 4xx with a code such as `plan_not_open`, `already_converted`). Pagination is `StandardPagination`. The OpenAPI schema is at `/api/schema/`, Swagger at `/api/docs/`.
Typical write: `POST scheduling/apply/` -> `scheduler.apply_plan` -> lock rows -> revalidate -> insert `Reservation` rows -> PostgreSQL exclusion constraint as the final guard.

## 4. Key constraints (enforced by the database, not only by code)
- `scheduling_reservation`: exactly one of machine/operator; `start < end`; exclusion constraints `no_equipment_double_booking`, `no_operator_double_booking` (`tstzrange '[)'` overlap + same resource, via `btree_gist`).
- `finance_invoice`: one invoice per booking (one-to-one); `0 <= amount_paid <= total_amount`; `total = base + extra - discount + tax - credited`.
- `finance_wageentry`: unique (operator, booking), so a work record is never paid twice.
- `toolrental_toolrental`: partial unique constraint, one open rental per tool.
- `fleet_sparepart.stock >= 0`; `stockmovement` sign matches kind; one open breakdown incident per machine (partial unique).
- `fieldwork_jobexecution`: one execution per booking; meter end >= start; positive acres; `fieldwork_syncoperation.op_id` unique (idempotent replay).
- `crm`: one crop record per field/season/year; one district override per unit; group-rate dates valid.
- Money is `numeric(12,2)` / Python `Decimal`; invoice lines and credit notes are immutable (`ImmutableModel`).

## 5. Transactions and locking
- Multi-table business operations are decorated with `@transaction.atomic` (booking start/complete/cancel, request convert, payments, payroll, EMIs, subsidy, breakdown, recovery approval, apply plan).
- Rows are locked with `select_for_update` in a fixed order (bookings, then machines, then operators, each by id) to avoid deadlocks; payments lock the invoice row; stock changes lock the part.
- Idempotency: invoice creation on completion, payments (`idempotency_key`), sync operations (`op_id`), breakdown reports (second report returns the open incident), request conversion (409 on repeat).
- Optimistic concurrency is not used; the DB constraints reject the loser of a race and the service reports a business error.

## 6. Offline sync design (operator PWA)
- `public/sw.js` (hand written) caches the app shell (network-first, cache fallback) and only the operator's own job list API response; never manager or finance data.
- IndexedDB (Dexie) database `kf_field_<userId>` holds cached jobs and a queue `{op_id, type, booking_id, timestamp, payload, status, retries, last_error}`. Every action (online too) goes through the queue.
- `POST fieldwork/sync/` accepts a batch; per operation returns `applied | conflict | rejected | failed`; a replay returns the stored result (`SyncOperation.op_id` unique). Conflicts (for example the manager already completed the job) are kept in `sync-conflicts/` for the Review queue; "Mark reviewed" never applies them.
- Photos are compressed (1280 px JPEG) and stored as text in queue items (max 30). Logout deletes the user's database and cache; another user opening the workspace purges others' databases.
- Tested manually in Chrome with DevTools Network -> Offline; the server side is covered by `fieldwork/tests.py`. Not tested on iOS Safari or real poor networks.

## 7. Simulator isolation
`simulator/core.py`: a `SimulationRun` row is created first; the scenario runs in `transaction.atomic()` holding a Postgres advisory lock (`pg_advisory_xact_lock`), then a private exception is raised so PostgreSQL discards every row written; only the stored result survives. Inside, `timezone.now` is patched to a fixed 10:00 clock (for that thread), the live calendar is hidden, weather restrictions are off. Before and after, row counts of 24 tables and an equipment digest are compared and stored in `run.isolation`; `simulator/tests.py` asserts equality for all six scenarios. Caveats: database ID sequences advance, and fleet/setting rows are briefly locked while a run executes.

## 8. Security model
- Authentication: JWT (access 30 min, refresh 1 day). The frontend keeps tokens in `localStorage` (XSS-exposed; fine for a demo, see production notes).
- Roles are enforced in the backend, not the UI. Default permission `ManagerOrOperatorReadOnly`: managers can do everything; operators are read-only except named actions. Finance, review, simulator, analytics reports, wages, equipment finance, tool settlement amounts are manager-only (`IsManager`).
- Object-level rules for operators: field-work endpoints return only their own jobs (other operators' jobs are 404) and no money fields; scheduling board/reservations show only their own jobs; global search is scoped in `search/services.py` (no farmers, invoices, payments, requests); fields/crop records are limited to their jobs' fields; Action centre shows only items involving them, read-only.
- Uploads: tool photos are validated (type and <= 5 MB); field photos are compressed client-side. Files go to local `MEDIA_ROOT`.
- CSV export neutralises formula-injection cells. Django admin is available to the manager superuser.
- Demo credentials (`manager` / `Krishi@123`, `operator1` / `Krishi@123`) are development-only.

## 9. Performance notes
Engine context is loaded once per run with prefetching and an in-memory overlay (no query per candidate). Analytics and dashboard sections use ORM aggregates and each optional section runs in a savepoint so one failure returns `null` plus a warning. Heavy pages (maps, charts, simulator) are code-split. Alerts and KPIs are computed on request (no caching); the bell polls every 90 s. `seed_scale` creates ~1,200 farmers for load experiments; no formal benchmark is recorded. PostgreSQL indexes exist on booking status/date, reservation start/end, farmer village.

## 10. What would change for production
Gunicorn/uvicorn behind a reverse proxy with TLS; `DJANGO_DEBUG=0`, a real secret, restricted `ALLOWED_HOSTS`/CORS; remove demo users; built frontend served statically; HttpOnly cookie or short-lived tokens in memory instead of `localStorage`; object storage (S3 or similar) for photos instead of local disk; a task queue (Celery/cron) for weather refresh, EMI status, reminders; real WhatsApp/SMS and UPI integrations (currently drafts and recorded references); road routing for travel time; rate limiting, audit log, backups and monitoring; frontend and end-to-end tests; background-safe alert caching.
