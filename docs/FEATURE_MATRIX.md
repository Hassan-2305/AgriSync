# Feature Matrix: problem statement -> KrishiFlow 2.0

Source: `Agri_Equipment_Rental_Management_System.pdf` (Dharti Agri Rentals). Every scene and sentence-level obligation is listed once.
Status values: **Implemented** (works end to end in code), **Partial** (works with a stated gap), **Not implemented**.
"Proof" names the test file (run with `docker compose exec backend python manage.py test`) and/or the doc in `docs/v2/`.
There are no automated frontend tests; UI behaviour is described in the v2 docs and was checked manually (see `KNOWN_LIMITATIONS.md`).
All demo data is synthetic.

## 1. Business context and rate card

| PDF obligation | Status | Source | Proof |
|---|---|---|---|
| Tractor+Rotavator Rs 1,000/h, Seed Drill Rs 900/acre, Combine Rs 2,000/acre, Small Tools Rs 300/day | Implemented | `bookings/models.py` (`Service`), `bookings/management/commands/seed_demo.py` | `bookings/tests.py`, `config/testing.py` |
| Fleet 8 tractors, 5 seed drills, 2 combines, 2 straw reapers, small tools, 10 operators | Implemented (demo seed; 6 rotavators and 7 small tools are invented, and tool units are extra in `seed_toolrental`) | `seed_demo.py`, `toolrental/management/commands/seed_toolrental.py` | README "Key assumptions" |
| ~1,200 farmers / 40 villages | Partial: default seed is 10 villages / 120 farmers; opt-in `seed_scale --villages 40 --farmers 1200` | `config/management/commands/seed_scale.py` | `docs/v2/platform.md` |
| Booking requests on calls / missed calls / WhatsApp get forgotten | Implemented (see section 2) | `crm/` | `crm/tests.py` |
| Machine schedule only the manager can read | Implemented: Dispatch Gantt, role-restricted board, operator workspace shows own jobs | `scheduling/views.py`, `SchedulingPage.jsx`, `OperatorWorkspacePage.jsx` | `scheduling/tests.py`, `fieldwork/tests.py` |
| Area and hours argued at payment time | Implemented (section 4) | `fieldwork/` | `fieldwork/tests.py` |
| Farmer dues in a khata | Implemented (Digital Khata) | `finance/khata.py`, `KhataPage.jsx` | `finance/tests.py` |
| Revenue per machine unclear | Implemented as operating contribution, not accounting profit | `analytics/profitability.py` | `analytics/tests.py`, `docs/v2/analytics.md` |

## 2. Calls before the monsoon

| PDF obligation | Status | Source | Proof |
|---|---|---|---|
| Know who they are, village, field, how big, which crop, when needed | Implemented | `crm/models.py` (`BookingRequest`, `FarmField`, `FieldCropRecord`), `bookings/models.py` | `crm/tests.py`, `docs/v2/crm.md` |
| No request lost, even a missed call | Partial: manual logging of phone / missed call / WhatsApp / walk-in / village rep / group in the Request inbox (`/inbox`); missed calls need only a phone number. No telephony, WhatsApp or voice-note integration (no audio stored) | `crm/models.py::BookingRequest`, `InboxPage.jsx` | `crm/tests.py` |
| Sarpanch wants machines for twenty families | Implemented: farmer groups, one booking per member via `POST /farmer-groups/{id}/book/` | `crm/views.py`, `crm/services.py` | `crm/tests.py` |
| Every booking confirmed in a simple Hindi message on the farmer's phone | Partial: Hindi/English text is generated per booking (`confirmation-message/?lang=hi`) with Copy and `wa.me` link. It is a draft; nothing is sent by the server | `crm/services.py`, `docs/v2/crm.md` | `crm/tests.py` |
| Each field saved once in acres; returning farmer never repeats | Implemented: `FarmField` stores original area/unit plus an acre snapshot | `crm/services.py::snapshot_field_area` | `crm/tests.py` |
| Bigha differs by district | Implemented: `DistrictLandUnit` overrides the conversion factor | `crm/models.py`, `farmers/models.py::LandUnit` | `crm/tests.py` |

## 3. After the 100 mm rain

| PDF obligation | Status | Source | Proof |
|---|---|---|---|
| Sow soybean only after 100 mm of rain | Implemented: editable `WeatherRule` (soybean 100 mm / 7 days seeded), Open-Meteo data per village, sowing status per village. A forecast alone never produces "ready for dispatch": a manager must confirm field conditions | `weather/` | `weather/tests/test_weather.py`, `docs/v2/geo-weather.md` |
| Real rain shown | Partial: real Open-Meteo data (usually dry in the off-season) plus a clearly labelled SIMULATED override for demos | `weather/services.py` | `docs/v2/geo-weather.md` |
| Every farmer wants a seed drill in the same five days (20 bookings vs 8 tractors) | Implemented: greedy Autopilot, preview then approve; Simulator scenario "Monsoon demand surge" measures it | `scheduling/engine.py`, `simulator/s1_monsoon.py` | `scheduling/tests.py`, `simulator/tests.py` |
| Cousin wants to jump the queue | Implemented: urgency counts only with a recorded reason, plus an aging rule; reasons shown in the queue. The reason text is not judged for substance | `scheduling/engine.py::queue_order` | `scheduling/tests.py` |
| Two operators gone home to sow their own fields | Implemented: `OperatorLeave`; Autopilot flags booked jobs hit by leave and suggests a move; Simulator "Operator shortage" | `scheduling/models.py`, `scheduling/autopilot.py`, `simulator/s3_operators.py` | `scheduling/tests.py`, `simulator/tests.py` |
| See at a glance which machine and operator is free and when | Implemented: resource Gantt (day/week) at `/scheduling` | `SchedulingPage.jsx`, `scheduling/views.py::BoardView` | `scheduling/tests.py` |
| Include travel time between villages | Implemented as an estimate: haversine km / `TRAVEL_SPEED_KMPH`, a hard constraint between jobs of the same machine/operator on a day. Not road routing | `scheduling/engine.py::Context.approach`, `geo/services.py` | `scheduling/tests.py`, `docs/SCHEDULING_ENGINE.md` |
| Fair order that everyone can see | Implemented: fair queue panel (arrival position vs served position + reason); per-booking explanation | `engine.queue_order`, `components/scheduling/*` | `scheduling/tests.py` |
| Farmer groups get their agreed rate | Implemented: `GroupRate` copied onto each booking as `agreed_rate` (never retroactive) | `crm/models.py`, `bookings/services.py` | `crm/tests.py` |
| One machine never promised to two farmers at the same time | Implemented: PostgreSQL exclusion constraints on `scheduling_reservation` (machine and operator) plus row locks | `scheduling/models.py` | `scheduling/tests.py` |
| Rain changes plans every day | Partial: weather risk surfaces in Action centre and `weather/affected-bookings/` recommends drier dates; reschedule (validate then move) is manual; nothing is rescheduled automatically | `weather/services.py`, `scheduling/scheduler.py::reschedule_booking` | `weather/tests/test_weather.py`, `scheduling/tests.py` |

## 4. Stuck in the black soil

| PDF obligation | Status | Source | Proof |
|---|---|---|---|
| Operator records start and end hour-meter readings on their phone | Implemented: operator workspace `/operator` (PWA) | `fieldwork/models.py::JobExecution`, `OperatorWorkspacePage.jsx` | `fieldwork/tests.py`, `docs/v2/fieldwork.md` |
| Area covered | Implemented | `JobExecution.actual_acres` | `fieldwork/tests.py` |
| Photo of the finished field | Implemented (start/end/other photos; compressed to 1280 px; media on local disk) | `JobPhoto`, `PhotoField.jsx` | `fieldwork/tests.py` |
| Farmer confirms on the screen | Implemented: name plus drawn signature ("Step 4 - Farmer confirms") | `JobFlow.jsx`, `fieldwork/services.py` | `fieldwork/tests.py` |
| Bill follows from what was recorded | Implemented: invoice built from the authorised quantity (approved or recorded), idempotent | `bookings/services.py::complete_booking`, `fieldwork/services.py` | `fieldwork/tests.py` |
| Hour stuck in wet black soil nobody wants to pay for | Implemented: stuck/pause time is `JobDowntime`, non-billable unless a manager authorises it | `fieldwork/models.py` | `fieldwork/tests.py`, `simulator/tests.py` |
| Farmer says 12 bigha, operator says 3 acres | Implemented: declared vs mapped vs recorded acres; difference over 15% holds the job as `disputed`, unbilled until a manager verifies it in the Review queue (`/review`) | `fieldwork/rules.py`, `geo/`, `ReviewQueuePage.jsx` | `fieldwork/tests.py`, `geo` tests, `simulator/tests.py` |
| Tank filled twice, nobody knows where diesel went; every diesel fill noted against machine and job | Implemented: `FuelLog` per machine and booking, fuel page `/fuel`, litres/hour consumption, two flag rules (indicators for review, not accusations) | `fieldwork/models.py::FuelLog`, `fieldwork/rules.py`, `FuelPage.jsx` | `fieldwork/tests.py` |
| Works in poor connectivity | Implemented (Chrome, DevTools-offline tested): service worker, IndexedDB queue, idempotent sync, conflict review | `frontend/public/sw.js`, `components/operator/*`, `fieldwork/views.py` | `fieldwork/tests.py` (server side only) |

## 5. Whitefly in August (tool rentals)

| PDF obligation | Status | Source | Proof |
|---|---|---|---|
| Forty farmers want a battery sprayer the same morning | Partial: individually tracked tool units with quick checkout and a status board; no waitlist/reservation workflow for scarce tools (`reserved` is a manager-set status) | `toolrental/` | `docs/v2/toolrental.md` |
| Every tool checked out and back in, with condition noted each time | Implemented: condition and notes at checkout and return, photos | `toolrental/models.py::ToolRental`, `ToolRentalsPage.jsx` | `toolrental/tests.py` |
| Late days charged on their own | Implemented: separate late line, daily rate x multiplier, never overlaps rental days | `toolrental/settlement.py` | `toolrental/tests.py` (worked example asserted) |
| Damage taken from the Rs 1,000 deposit, rest returned without argument | Implemented: manager-authorised damage amount; deposit applied; refund or `balance_due`; settlement preview explains "why this amount" | `settlement.py`, `DepositLedger` | `toolrental/tests.py` |
| Staff always know which tool is with which farmer, and who is late | Implemented: "Who has what" view; overdue derived at read time; chase drafts | `toolrental/views.py`, `ToolRentalsPage.jsx` | `toolrental/tests.py` |
| Farmer keeps a pump a week and stops answering | Implemented: mark unreachable, write-off (retains deposit, charges rental + late days) | `toolrental/services.py::write_off` | `toolrental/tests.py` |

## 6. The wheat harvest in March

| PDF obligation | Status | Source | Proof |
|---|---|---|---|
| Machines serviced on time by engine hours | Implemented: computed maintenance status from engine hours (approaching / due / overdue), optional mandatory-service block in allocation | `fleet/services.py::maintenance_status, is_allocatable`, `equipment/models.py` | `fleet/tests.py` |
| Spare parts stocked before the season | Partial: spare-part inventory, signed stock movements (never negative), low-stock list and Action-centre alert, "repair delayed: waiting for part" banner. No seasonal demand forecast or purchase orders | `fleet/models.py::SparePart, StockMovement` | `fleet/tests.py` |
| Breakdown reaches the mechanic at once | Partial: a breakdown (operator or manager) immediately creates an incident and a work order, raises a "Breakdown affecting bookings" Action-centre alert when bookings are affected, and takes the machine out of scheduling. No SMS/call/WhatsApp to a mechanic | `fleet/services.py::report_breakdown` | `fleet/tests.py` |
| Waiting farmers should be told | Partial: draft messages per affected farmer in the recovery proposal; nothing is sent | `fleet/recovery.py` | `fleet/tests.py`, `docs/v2/fleet.md` |
| Three farmers waiting behind a broken harvester | Implemented: recovery proposal (swap machine / re-plan / later slot), approve re-validates under locks, bills the finished part and books a continuation; Simulator "Machine breakdown" | `fleet/recovery.py`, `RecoveryWorkspace.jsx` | `fleet/tests.py`, `simulator/tests.py` |
| Every harvest followed by a straw-reaper booking (stubble burning penalty) | **Implemented as a recommendation workflow.** Completing a combine job creates a `FollowUp`; the manager confirms (creates the real reaper booking at the current price, with an informational earliest-slot) or dismisses with a note; summary gives coverage %. Not booked automatically; no environmental claims | `bookings/followups.py`, `views_followups.py`, `frontend/src/components/followups/`, alert `harvest_followup_pending` | `bookings/tests_followups.py`, `docs/v2/followups.md` |

## 7. The owner, after the wheat is sold

| PDF obligation | Status | Source | Proof |
|---|---|---|---|
| Which machines made money / sat idle | Implemented: per-machine revenue, fuel, maintenance, operator cost, operating contribution, utilisation %, flags (underutilised, high cost/hour, costs exceed revenue). Caveat: not accounting profit; split by machine-hours | `analytics/profitability.py`, `AnalyticsPage.jsx` | `analytics/tests.py` |
| Who still owes us | Implemented: Digital Khata per farmer, overdue flags, village dues | `finance/khata.py`, `KhataPage.jsx` | `finance/tests.py` |
| Cash in the field, UPI, pay after crop is sold | Implemented: cash and UPI recorded (UTR typed by staff; no UPI processing); "pays after harvest" with expected date; partial payments, idempotency key, overpayment rejected | `finance/services.py`, `finance/khata.py` | `finance/tests.py` |
| Tractor loan EMIs | Implemented: asset + generated EMI schedule, upcoming/overdue, mark paid, obligations view | `finance/assets.py`, `EquipmentFinancePage.jsx` | `finance/tests.py` |
| None of it in one place | Implemented: owner command centre (`/`), Analytics (`/analytics`), Action centre (`/actions`) | `dashboard/`, `analytics/` | `dashboard/tests.py`, `analytics/tests.py` |
| One clear bill with each job, acre and hour | Implemented: invoice with base, extra lines, discounts, credit notes, recorded field basis; print / Save as PDF via browser | `finance/models.py`, `BillingPage.jsx` | `finance/tests.py` |
| Reminder until it is paid | Partial: Hindi/English reminder drafts (copy / `wa.me`), "I sent this myself" log, overdue flags and Action-centre alert. Nothing is sent or repeated automatically | `finance/khata.py`, `ReminderDialog.jsx` | `finance/tests.py` |
| Machine hire carries no GST | Implemented as a default: tax 0% with an explanatory note, configurable. No legal claim beyond that default | `finance/models.py::FinanceSetting, TaxConfig` | `finance/tests.py` |
| Operators paid for their hours | Implemented: pay periods, generate / approve / pay, overtime, one wage entry per (operator, booking) enforced by the DB | `finance/payroll.py`, `PayrollPage.jsx` | `finance/tests.py` |
| 40% subsidy claim for the new harvester tracked | Implemented as a tracker: document checklist, status history, expected amount = percent x eligible cost. 40% is a configurable example; eligibility is not verified and nothing is filed | `finance/assets.py::SubsidyClaim` | `finance/tests.py` |
| Business today / this week / this season | Implemented: range selector (today, week, month, season, custom; seasons defined once in `analytics/ranges.py`) | `analytics/ranges.py`, `dashboard/` | `dashboard/tests.py`, `analytics/tests.py` |
| Income and running cost per machine, how busy each is | Implemented | `analytics/profitability.py` | `analytics/tests.py` |
| Money owed by village | Implemented (job invoices only; tool-rental dues appear in the farmer ledger) | `finance/khata.py::village_dues`, `analytics/` villages report | `finance/tests.py`, `analytics/tests.py` |
| Share these numbers | Implemented: streaming CSV export per report (formula-injection safe), printable statements. No scheduled email/WhatsApp sharing | `analytics/exports.py` | `analytics/tests.py` |

## 8. Extra items beyond the PDF (V2 brief)

| Capability | Status | Source | Proof |
|---|---|---|---|
| Explainable Autopilot with preview / approve / re-validation | Implemented | `scheduling/engine.py`, `scheduler.py`, `autopilot.py` | `scheduling/tests.py` |
| Drag-and-drop / dialog reschedule with dry-run validation | Implemented (mouse drag; touch uses the job-drawer button) | `scheduler.py::validate_move, reschedule_booking` | `scheduling/tests.py` |
| Field mapping: draw boundaries, map vs declared vs actual acres | Implemented (Leaflet + OpenStreetMap; estimate, not a land survey) | `geo/`, `FieldMapPage.jsx` | `geo/tests/test_geo.py` |
| Offline-first operator PWA | Implemented and tested in Chrome only | `frontend/public/sw.js`, `components/operator/` | `docs/v2/fieldwork.md` (manual demo) |
| Owner analytics + Action centre (13 alert types) | Implemented | `analytics/actions.py` | `analytics/tests.py` |
| Scenario simulator (6 scenarios, rolled-back isolation, isolation digest) | Implemented | `simulator/` | `simulator/tests.py` |
| Global search + command palette (Ctrl/Cmd+K) | Implemented; role-scoped in the backend | `search/services.py` | `search/tests.py` |
| Review queue for verified work and sync conflicts | Implemented | `ReviewQueuePage.jsx` | `fieldwork/tests.py` |
| Demo-data consistency audit | Implemented | `config/management/commands/check_demo_consistency.py` | `config/tests.py` |
| Role-based access (manager / operator) | Implemented, enforced server-side | `accounts/permissions.py`, per-app views | per-app tests |
| Real WhatsApp / SMS / UPI / telephony | Not implemented (drafts and recorded references only) | - | `KNOWN_LIMITATIONS.md` |
| Multi-day jobs, road routing, native apps | Not implemented | - | `PHASE_2_ROADMAP.md` |
