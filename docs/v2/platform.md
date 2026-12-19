# Platform: shell, search, review queue, demo data

All demo data is synthetic. Nothing here uses AI or external services.

## Global search (`GET /api/v1/search/?q=&limit=`)
- App `backend/search` (registered in `INSTALLED_APPS` and `config/api_urls.py`). Case-insensitive substring match, >= 2 characters, `limit` per group (default 5, max 10). Exact code/reference/phone matches sort first. No ranking model, no fuzzy matching, no typo tolerance.
- Groups: farmers (name, phone), bookings (reference, farmer name), equipment (code, name, brand), operators (name, phone), tool units (code, name), tool rentals (tool code, farmer), invoices (reference, farmer), villages, requests (caller, phone, #id). Each item has a deep link (`/farmers/:id`, `/bookings?booking=`, `/billing?invoice=`, `/equipment?machine=`, `/operators?operator=`, `/farmers?village=`...).
- Roles are enforced in `search/services.py`, not the UI. Manager: everything. Operator: only their OWN assigned jobs (by reservation), equipment, tool units, villages. Never farmers, invoices, payments, rentals/deposits, requests or colleagues. Covered by `search/tests.py`.

## Command palette (Ctrl/Cmd+K, or the topbar search box)
One accessible dialog (combobox + listbox, arrow keys, Enter, Esc, `aria-activedescendant`). Empty: recent searches (localStorage `kf_recent_searches`, max 6, clearable), quick actions, "Go to <page>" for every nav page the role can see. Typing: matching commands first, then data results (debounced 250 ms, stale responses ignored).
Quick actions (manager) navigate to a real dialog via `?do=` handled by `hooks/useQuickAction.js` (one line added to each page): New booking (`/bookings`), Log a request (`/inbox`), Report breakdown (`/fleet`), Check out a tool (`/tools`), Run auto-allocate (`/scheduling`, opens the usual confirmation, or says nothing is pending). Record payment goes to Digital Khata (pick a farmer there). The `do` param is removed after use.

## Notification centre (bell)
Reads `GET /actions/summary/` (counts by severity) and `GET /actions/?status=open` (first 6) from the analytics Action Centre. A 404 shows a calm "not available" state. The list has no server `limit`; the client slices. Summary polls every 90 s; the list loads when opened. Links to each alert's own link and to `/actions`.

## Shell
Breadcrumbs row under the topbar derived from the route (`/farmers/:id` shows the farmer's name; page title and `document.title` follow). Profile menu (name, role, Search, Preferences, Sign out). Sidebar groups fold (remembered per browser; the group holding the open page never hides), mobile drawer has a Search button. Skip link, `main` focus target, route-change announcement for screen readers.
Preferences (localStorage `kf_prefs`, this browser only), all real: density (compact = tighter table rows/spacing, ~10 px less per row), operator-label language (English-first or Hindi-first in the operator workspace's two-language labels; also togglable on the operator "Me" tab), motion (Reduce forces the reduced-motion rules, otherwise the OS setting), start page (applied once per browser session when you open `/`).

## Review queue (`/review`, manager only)
`ReviewQueuePage.jsx`, `components/review/*`, `services/review.js`. Tab 1: finished jobs with `needs_review` (`GET fieldwork/executions/?needs_review=true`), with "recently verified" view. The drawer shows recorded vs booked, downtime (tick which stops are billable), photos/signature, and posts to `executions/:id/verify/` (`accept: recorded|declared`, `approved_acres`, `approved_hours`, `downtime[]`, `note`). The server recomputes and re-bases the invoice; the price line in the UI is a preview only. Tab 2: offline sync conflicts (`fieldwork/sync-conflicts/`); "Mark reviewed" only clears the entry, it never applies it (the dialog says so).

## Demo data commands (`backend/config/management/commands`, `config` is in INSTALLED_APPS for this)
- `seed_all`: ensure_demo_users, seed_demo, seed_crm, seed_weather, seed_scheduling, seed_fleet, seed_toolrental, seed_fieldwork, seed_finance, seed_platform, then any other `seed_*` found, then counts and `check_demo_consistency`. Idempotent (tested: second run changes no counts). `docker-compose.yml` runs it when `SEED_DEMO_ON_START=1`.
- `seed_platform`: two synthetic offline-sync conflicts for the review queue.
- `seed_scale --villages 40 --farmers 1200`: opt-in bulk mode (synthetic villages/farmers 96xxxxxxxx, one field per farmer, ~12 completed jobs per 100 farmers with invoices/payments). Deterministic and idempotent (marker `[scale-N]`). Not part of seed_all, so default start-up stays 10 villages / 120 farmers.
- `check_demo_consistency [--strict]`: read-only audit (exit 1 on errors): invoice total = components, paid <= total, paid = sum of payments, status matches amounts, base = authorised quantity x rate, completed jobs have invoices, no overlapping reservations per machine/operator, no leave over a booked job, tool status vs open rental, deposit ledger = deposit, EMI count/sequence/dates vs tenure, fuel cost, converted requests. Runs on any data, not just demo.
- Seed fix: `seed_scheduling` no longer puts an operator on leave during a day they already hold a job.

## Demo accounts (dev only)
manager / Krishi@123 (manager, superuser); operator1 / Krishi@123 (operator, linked to Ramesh Patidar; use `/operator`).

## Not built / limits
Search has no ranking, fuzzy match or full-text index. No push notifications (bell polls). Preferences are per browser, not per account. The `?do=` actions exist only for the five listed dialogs.
