# KrishiFlow 2.0 - Every field. Every machine. One flow.

Operations ERP for **Dharti Agri Rentals** (Indore), a farm-machinery rental business. It takes a farmer from the first call to the last payment after harvest: requests, fair scheduling, field work with proof, tool rentals, billing, dues, fleet health and owner analytics. It is an internal tool, not a marketplace. Scheduling is a custom explainable greedy algorithm (no AI/LLM). All demo data is synthetic.

## Problem-statement coverage
Built against `Agri_Equipment_Rental_Management_System.pdf` (scenes: calls before the monsoon, the 100 mm rain, black soil, whitefly, wheat harvest, the owner after the sale). The line-by-line mapping is in [`docs/FEATURE_MATRIX.md`](docs/FEATURE_MATRIX.md).
In short: requests inbox, fields in acres, groups and agreed rates, Hindi confirmation drafts, rain-aware sowing, fair visible scheduling, travel-time estimates, no double booking, verified field work with fuel per machine and job, tool deposits/late/damage settlement, engine-hour servicing, spare parts, breakdown recovery, Digital Khata, EMIs, wages, subsidy tracker, no-GST default, today/week/season analytics, CSV export.
**Straw-reaper follow-up:** a completed combine job creates a recommendation (Bookings > Harvest follow-ups) that a manager confirms or dismisses; nothing is booked automatically. **Drafts only (nothing is sent):** Hindi confirmations, reminders, breakdown notices. See [`docs/KNOWN_LIMITATIONS.md`](docs/KNOWN_LIMITATIONS.md).

## Core innovations
- **Explainable Autopilot scheduling** - greedy, constraint-aware, every decision comes with reasons and the rejected alternatives; **no double booking even under races**, enforced by PostgreSQL exclusion constraints.
- **Preview / approve workflow** - Autopilot proposes, the manager reviews the reasons, approval re-validates every item under row locks and reports what no longer fits.
- **Breakdown recovery proposals** - affected jobs re-planned (swap machine, re-plan, later slot), finished part billed, remainder continued, farmer messages drafted.
- **Weather-aware sowing window** - 100 mm rule per village from Open-Meteo, but a manager must confirm field readiness before dispatch.
- **Verified field work + offline-first operator PWA** - meter, acres, photo, farmer signature; bill follows the record; disputes held for review; idempotent sync.
- **Tool-rental settlement** - rental days, late days and damage computed from policy; deposit applied, rest refunded.
- **Digital Khata** - per-farmer ledger, cash/UPI (recorded only), pay-after-harvest, partial payments, village dues.
- **Owner analytics + Action centre** - machine operating contribution and utilisation, 13 live alert types, CSV export.
- **Scenario simulator with rolled-back isolation** - six scenarios on the real engines; stored result only, with proof that live row counts are unchanged.

## Technology
React 18 (Vite, Tailwind, Recharts, Leaflet, Dexie) - Django 5.2 + DRF + SimpleJWT + drf-spectacular - PostgreSQL 16 - Docker Compose. Open-Meteo (weather, no key) and OpenStreetMap tiles are the only external services.

## Architecture (overview)
```mermaid
flowchart LR
  UI[Manager UI] -->|JWT /api/v1| API[Django + DRF]
  PWA[Operator PWA<br/>offline queue] -->|fieldwork/sync| API
  API --> APPS[bookings, scheduling, crm, weather, geo, fieldwork,<br/>fleet, toolrental, finance, analytics, simulator, search]
  APPS --> DB[(PostgreSQL 16)]
  APPS --> OM[Open-Meteo]
```
Details: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md). Algorithm: [`docs/SCHEDULING_ENGINE.md`](docs/SCHEDULING_ENGINE.md).

## Setup and run
Requires Docker with Compose.
```bash
cp .env.example .env              # development values only
docker compose up -d --build      # db + backend (migrate, demo users, seed) + frontend
```
First start needs about 60 seconds (migrations + seeding); watch with `docker compose logs -f backend`.

| What | URL |
|---|---|
| App | http://localhost:5180 |
| API / Swagger | http://localhost:8010/api/v1/ , http://localhost:8010/api/docs/ (schema `/api/schema/`) |
| Django admin | http://localhost:8010/admin/ |
| PostgreSQL | `localhost:5440` (user/db/password from `.env`) |

The backend container runs `migrate`, `ensure_demo_users`, then `seed_all` if `SEED_DEMO_ON_START=1`, then the dev server.
```bash
docker compose exec backend python manage.py seed_all          # (re)seed everything, idempotent
docker compose exec backend python manage.py seed_scale --villages 40 --farmers 1200   # optional bulk data
docker compose exec backend python manage.py check_demo_consistency
docker compose down -v && docker compose up -d                 # reset: wipe the database and start fresh
docker compose exec frontend npm run build                     # production build check (output in dist/)
```

## Testing
```bash
docker compose exec backend python manage.py test              # real PostgreSQL; test counts change, run it for the current result
```
Last verified run: run the command above; this README does not quote a count. There are no automated frontend tests. Backend suites live in each app's `tests.py` (or `tests/`).

## Environment variables (`.env`, see `.env.example`)
| Variable | Meaning (default) |
|---|---|
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | Database name/user/password (`krishiflow` / `krishiflow` / `krishiflow_dev_pw`) |
| `POSTGRES_HOST`, `POSTGRES_PORT` | Inside compose: `db`, `5432` |
| `DJANGO_SECRET_KEY`, `DJANGO_DEBUG`, `DJANGO_ALLOWED_HOSTS` | Dev key, `1`, `*`. Change all for production |
| `SEED_DEMO_ON_START` | `1` seeds demo data when the backend starts (idempotent) |
| `SCHEDULE_DAY_START_HOUR`, `SCHEDULE_DAY_END_HOUR` | Working day, 6 and 18 |
| `SCHEDULE_HORIZON_DAYS`, `SCHEDULE_SLOT_MINUTES` | Search window 14 days, 30-minute slots |
| `DEPOT_NAME`, `DEPOT_LAT`, `DEPOT_LON`, `TRAVEL_SPEED_KMPH` | Depot and average speed for straight-line travel estimates (Indore, 25) |
| `GEO_DISCREPANCY_THRESHOLD_PCT` | Declared-vs-mapped acres flag threshold (10) |
| `FLEET_SERVICE_WARNING_HOURS`, `FLEET_SERVICE_WARNING_PERCENT`, `FLEET_SERVICE_DUE_GRACE_HOURS` | Service warning thresholds (50 h, 10 %, 5 h) |
| `DB_PORT`, `BACKEND_PORT`, `FRONTEND_PORT` | Host ports 5440, 8010, 5180 |
| `VITE_API_PROXY_TARGET` | Vite dev proxy target (`http://backend:8000`) |

Other thresholds (analytics, action centre, field-work rules) are Django settings with defaults, documented in `docs/v2/`.

## Demo credentials (development only)
`manager / Krishi@123` (full access, Django-admin superuser) and `operator1 / Krishi@123` (own jobs only, use `/operator`). Never use them outside development.

## Demo scenarios (`/simulator`, manager only, rolled back, nothing live changes)
1. Monsoon demand surge - 20 seed-drilling requests in 5 days, 2 operators on leave.
2. Machine breakdown - a combine fails with jobs queued; recovery proposal.
3. Operator shortage - the busiest operators become unavailable; jobs re-decided.
4. Damaged and overdue tool - sprayer returns days late with a cracked tank; deposit settlement.
5. Field work dispute - 12 bigha vs mapped vs recorded acres; held, verified, billed on verified area.
6. Harvest payment collection - partial payments, ledgers and village dues.
A 3-5 minute walkthrough is in [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md).

## Documentation (`docs/`)
[`LIVE_REVIEW_GUIDE`](docs/LIVE_REVIEW_GUIDE.md) (start here) - [`FEATURE_MATRIX`](docs/FEATURE_MATRIX.md) - [`ARCHITECTURE`](docs/ARCHITECTURE.md) - [`SCHEDULING_ENGINE`](docs/SCHEDULING_ENGINE.md) - [`DEMO_SCRIPT`](docs/DEMO_SCRIPT.md) - [`KNOWN_LIMITATIONS`](docs/KNOWN_LIMITATIONS.md) - [`CODE_MAP`](docs/CODE_MAP.md) - [`DATABASE_GUIDE`](docs/DATABASE_GUIDE.md) - per-module notes in `docs/v2/` - Phase 1: [`SCHEDULER_GUIDE`](docs/SCHEDULER_GUIDE.md), [`LIVE_CODING_EXERCISES`](docs/LIVE_CODING_EXERCISES.md), [`PHASE_2_ROADMAP`](docs/PHASE_2_ROADMAP.md).

## Key assumptions
Rates from the PDF: tractor+rotavator Rs 1,000/h, seed drill Rs 900/acre, combine Rs 2,000/acre, small tools Rs 300/day (Rs 1,000 deposit); machine hire for farming is billed with 0% tax by default (configurable). Invented for the demo: straw-reaping rate, extra rotavators/tools, work-rates, village/farmer counts, bigha = 0.25 acre, every name and history. Jobs must fit one working day. Farmers are soft-deleted so history is kept.
