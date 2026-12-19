# Analytics, owner command centre and action centre (apps `analytics`, `dashboard`)

Everything is computed from other apps' real rows on request (ORM aggregates, Decimal money). No seed data is needed or provided
(`seed_analytics` does not exist on purpose). Pages: `/` (dashboard), `/analytics` (manager), `/actions` (all roles). API client: `src/services/analytics.js`.

## Dashboard (`GET /dashboard/?range=today|week|month|season|custom&start=&end=`)
Original keys unchanged; added `range`, `kpis`, `warnings`. Ranges are resolved in `analytics/ranges.py` (the ONLY place seasons are defined:
Kharif Jun-Oct, Rabi Nov-Mar, Zaid Apr-May; week = Mon-Sun; `last12` = 12 whole months). KPIs: farmers, machines, active jobs, pending/completed,
fleet utilisation, invoiced vs COLLECTED (invoice date vs payment date), outstanding, fuel, maintenance, wages, EMI next 30 days, equipment needing attention.
Each optional section runs in a savepoint: a failure returns `null` for it and its name in `warnings` (never a 500). Operators get no money (`finance` and `kpis.money` null).

## Machine profitability (`GET /analytics/profitability/`), method (also printed on the page)
Cohort = jobs completed in range. Invoice split across machines by reserved machine-hours (whole paise, largest remainder, so no double counting); operators are not machines.
Collected = pro-rata share of cash paid to date. Fuel = FuelLog in range; maintenance = completed work orders in range; operator cost = wage entries of the cohort split by the same share.
Utilisation = reserved hours inside 06:00-18:00 / (days elapsed x 12 h), cancelled bookings excluded, machine counted from its creation date.
**Operating contribution = revenue - fuel - maintenance - operator cost. NOT accounting profit** (no depreciation, EMI/interest, insurance, overheads, tax).
Flags (settings `ANALYTICS_UNDERUTILISED_PCT`=25, `ANALYTICS_HIGH_COST_FACTOR`=1.5): underutilised (<25%, machine available); high cost/hour (>1.5x median of its category, or of the fleet if the category has <3 machines with data); costs exceed revenue.

## Other reports (all manager-only, all take `range`)
`/analytics/villages/` (bookings by requested date, invoiced by invoice date, cash by payment date, outstanding/overdue now), `services/`, `crops/` (via Booking.field.crop; others "Not recorded"),
`seasonal/` (every month of range, season roll-up), `service-levels/` (wait = created to start; on time = within 60 min of scheduled end and not after needed_by), `downtime/` (incident + repair-order time, overlaps once),
`drilldown/?dimension=village|service|crop|month&value=` (<=500 bookings), `export/<report>/` streaming CSV (UTF-8 BOM, csv-module quoting, cells starting with = + - @ tab CR get a leading apostrophe).

## Action centre (`analytics/actions.py`)
`GET /actions/?severity=&type=&status=active|all|open|acknowledged|snoozed|resolved`, `GET /actions/summary/` (open counts by severity), `POST /actions/{acknowledge,resolve,snooze,reopen}/` `{key, note, hours}` (managers).
Alerts are regenerated from live rows each call (13 types: maintenance, breakdown vs bookings, urgent unassigned, operator leave clash, rain risk via weather.services, tool overdue, low stock, farmer dues, EMI, subsidy, missed calls, field disputes, sync conflicts).
Each has key, severity, title, explanation, entity, recommended action, deep link, timestamp, status. `AlertState` stores only decisions; when a condition clears the row is stamped `cleared_at`, and if the same key returns it is open again.
Snooze expires by itself. A failing source is named in `warnings` and does not clear other decisions. Operators see only maintenance, breakdown, leave, rain and field-review alerts that involve them, no money, read-only.
Thresholds: needed-by within 3 days, EMI within 7 days, leave look-ahead 30 days, deferred-until-harvest invoices are not "overdue" before their promised date (settings `ACTIONS_*`).

## Limitations
- Revenue split by reserved hours ignores that a tractor may be worth more than an attachment; no per-machine rate card exists.
- Collected cash on profitability is "to date", not limited to the range. Tool-rental revenue and dues are not in these reports.
- Utilisation uses every calendar day (no holidays/weather lost days). Fuel logs without recorded machine hours still count as cost.
- Alerts are computed on request (no push/SMS); rain alerts inherit the weather app's data (may be simulated, labelled).
- Tested with Django tests (analytics, dashboard); charts were checked visually at 1440/390/360 only.
