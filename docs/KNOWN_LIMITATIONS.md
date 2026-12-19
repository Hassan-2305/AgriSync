# Known Limitations (honest list)

Consolidated from every `docs/v2/*.md` plus project-wide caveats. Nothing here is hidden in the UI where it matters (labels such as SIMULATED, "estimate", "Draft - not sent").

## Not implemented
- **Straw-reaper follow-up after harvest.** Built as a recommendation workflow (`docs/v2/followups.md`): completing a combine job creates a follow-up a manager must confirm or dismiss; it is never booked automatically, and confirming only checks the earliest slot informationally. Coverage % is plain acres of completed reaper jobs over acres harvested.
- No real WhatsApp, SMS, telephony or voice-note handling. Confirmations, reminders, breakdown notices and tool chasers are drafts the user copies or opens via `wa.me`; the Request inbox is filled by hand (missed calls need only a phone number).
- No UPI/bank processing: staff type the UTR/reference, KrishiFlow only records it. No payment gateway.
- No multi-day machine jobs, no road routing, no native mobile apps, no push notifications (the bell polls every 90 s).
- No tool-reservation/waitlist workflow for scarce tools (`reserved` is manager-set only); no tool-rental revenue or dues in analytics and village dues.
- No seasonal spare-parts forecast or purchase orders; parts promised to other open work orders are not netted off the shelf count.
- No refunds module (a credit note can only reduce what is outstanding); no automatic repeating reminders.

## Demo data is synthetic
Everything seeded is invented. Not in the PDF: straw-reaping rate (Rs 700/acre), 6 rotavators, 7 small tools and the tool-unit list (12 units, e.g. SPR-04, PMP-02), work-rates (acres/hour), 10 villages / 120 farmers (PDF: about 40 villages / 1,200; `seed_scale` can generate that many), bigha = 0.25 acre (editable per locality and per district), all names/phones/histories, approximate village coordinates, fields for about 70% of farmers, 3 farmer groups (one with a 10% season rate), 12 inbox requests, fuel history and the two fuel flags, two sync conflicts, leave dates, the tractor loan and the harvester 40% subsidy claim (40% is a configurable example, not an entitlement), the soybean rule (100 mm / 7 days; editable, not agronomic advice), the default diesel price, wage rates, and the machine "HC-02 snapped belt" storyline. Scenario inputs in the Simulator are generated from a seed, not copied from real customers.

## Analytics and finance caveats
- **Profitability is operating contribution, not accounting profit** (revenue - fuel - maintenance - operator cost; no depreciation, EMI/interest, insurance, overheads, tax).
- **Attribution method:** the invoice is split across machines by reserved machine-hours, but fuel is logged against the tractor. On thin demo data a tractor can therefore show negative contribution while the attached implement looks profitable. There is no per-machine rate card, and a tractor is not weighted as worth more than an attachment.
- "Collected" on the profitability page is cash to date, not limited to the range. Utilisation counts every calendar day (no holidays or weather-lost days). Fuel logs without recorded machine hours still count as cost.
- Village dues cover job invoices only; tool-rental dues appear in each farmer's ledger. Khata shows tool refunds as debits (accounting reversal).
- Wage overtime is split per job in generation order; EMI "overdue" status updates when the page/API reads obligations (no background job). Subsidy tracking does not verify eligibility or file anything. No GST is a configurable default, not legal advice.
- Print/Save-as-PDF output was not verified on real printers.

## Scheduling and recovery
- Greedy earliest-feasible, not optimal; recovery search is also greedy per booking and ignores travel time and weather.
- Travel time is a straight-line estimate at an average speed (not road routing); machines are assumed to return to the depot overnight; breakdown windows come from equipment status only.
- Stored explanations exist for previews/new allocations, not reconstructed for older bookings. Drag-and-drop needs a mouse (touch uses the job-drawer button).
- Urgency needs a non-empty recorded reason to count (`queue_order`), but the reason text is not judged for substance. **Doc discrepancy:** `docs/v2/simulator.md` and the Simulator's "cousin" finding text say the engine does not check the justification; the current engine code does require a recorded reason. Describe what the engine does (see `SCHEDULING_ENGINE.md`) and re-check the Simulator wording before a live demo.
- In-progress done quantity in a recovery can be an elapsed-time estimate when no field record exists (labelled, editable).
- Group-rate windows are not checked for overlap (latest `valid_from` wins). Quantity conversion from caller words only understands configured land units (acre, bigha, hectare). Phone numbers are normalised to India +91 only.

## Weather, maps, simulation
- Open-Meteo shows real data, which is dry outside the monsoon, so use the Weather simulation panel (always labelled SIMULATED) to demo the 100 mm story. Without internet the village shows "No data". Readiness is per village. The rainfall window includes today's partial value.
- Maps use OpenStreetMap tiles (need internet); there is no live GPS (positions are scheduled locations or a breakdown's last report); polygons have one outer ring; area is a map-derived estimate, not a certified survey.
- Simulator: ID counters advance on every run and fleet rows are briefly locked; a run hides the live calendar, so live availability is not reflected; the manual baseline is a simple FCFS routine, not a measurement of any real dispatcher; machine contribution there is revenue split, not profit.

## Offline PWA and field work
- Offline mode was tested only in Chrome using DevTools Network -> Offline. Not tested on iOS Safari, real poor networks or different devices. The service worker needs one prior online visit. Photos offline are limited by browser storage quota (max 30 queued). Hour-meter continuity between jobs is not enforced. Fuel analysis is only as good as the meter readings.
- Service-worker caching is hand written and minimal; no background sync API.

## Engineering and operations
- **No automated frontend tests** (no unit, component or end-to-end tests). UI behaviour was checked manually, mostly at 1440, 390 and 360 px widths.
- Docker setup is development only: Django `runserver`, Vite dev server, hot reload, `DEBUG=1`, CORS open in debug. No production hardening, no gunicorn/TLS, no rate limiting, no audit log, no backups. JWT is kept in `localStorage`.
- Photos and signatures are stored on local disk (`MEDIA_ROOT`) and in the DB; no object storage or image compression on the server.
- Alerts and KPIs are computed per request (no caching); search has no ranking, fuzzy matching or full-text index. Preferences are per browser.
- Disk space was tight during development; some screens were checked only at limited sizes (see per-module docs).
- Test counts are not recorded in the docs (they change); see Testing in `README.md`.
