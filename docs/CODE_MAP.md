# Code Map

Backend paths are under `backend/`, frontend under `frontend/src/`. API prefix `/api/v1/`.

| Feature | Frontend file | API endpoint | Backend view | Serializer | Business logic | Model |
|---|---|---|---|---|---|---|
| Login / session | `pages/LoginPage.jsx`, `services/auth.jsx`, `services/api.js` | `POST auth/login/`, `auth/refresh/`, `GET auth/me/` | `accounts/views.py::LoginView, RefreshView, MeView` | `accounts/serializers.py::LoginSerializer` | `accounts/permissions.py` | `accounts.User` |
| Dashboard | `pages/DashboardPage.jsx`, `components/dashboard/*` | `GET dashboard/` | `dashboard/views.py::DashboardView` | (plain dict) | `dashboard/services.py::build_dashboard` | aggregates over all |
| Farmers | `pages/FarmersPage.jsx`, `components/farmers/*`, `services/farmers.js` | `farmers/` (CRUD, soft delete), `farmers/{id}/reactivate/` | `farmers/views.py::FarmerViewSet` | `farmers/serializers.py::FarmerSerializer` | `Farmer.save()` (acres), `with_farmer_stats` | `farmers.Farmer, Village, LandUnit` |
| Equipment | `pages/EquipmentPage.jsx`, `services/equipment.js` | `equipment/` | `equipment/views.py::EquipmentViewSet` | `equipment/serializers.py::EquipmentSerializer` | compatibility via `Equipment.compatible_tractors` | `equipment.Equipment` |
| Operators | `pages/OperatorsPage.jsx`, `services/operators.js` | `operators/` | `equipment/views.py::OperatorViewSet` | `OperatorSerializer` | shift validation in serializer | `equipment.Operator` |
| Service price list | `pages/SettingsPage.jsx`, `services/serviceCatalog.js` | `services/` (GET, PATCH) | `bookings/views.py::ServiceViewSet` | `bookings/serializers.py::ServiceSerializer` | - | `bookings.Service` |
| Bookings | `pages/BookingsPage.jsx`, `services/bookings.js` | `bookings/`, `bookings/estimate/` | `bookings/views.py::BookingViewSet` | `BookingSerializer`, `BookingWriteSerializer` | `bookings/services.py::create_booking, compute_pricing, update_pending_booking` | `bookings.Booking` |
| Schedule / auto-allocate | `pages/SchedulingPage.jsx`, `services/scheduling.js` | `bookings/{id}/schedule/`, `POST scheduling/auto-allocate/`, `GET scheduling/reservations/` | `BookingViewSet.schedule`, `scheduling/views.py::AutoAllocateView, ReservationViewSet` | `scheduling/serializers.py::ReservationSerializer` | `scheduling/scheduler.py::allocate_booking, allocate_pending_bookings` | `scheduling.Reservation` |
| Start / complete / cancel job | `pages/BookingsPage.jsx` (dialogs) | `bookings/{id}/start/`, `complete/`, `cancel/` | `BookingViewSet.start/complete/cancel` | `StartSerializer`, `CompleteSerializer` | `bookings/services.py::start_booking, complete_booking, cancel_booking, ALLOWED_TRANSITIONS` | `bookings.Booking` |
| Invoices | `pages/BillingPage.jsx`, `services/invoices.js` | `invoices/`, `invoices/summary/` | `finance/views.py::InvoiceViewSet` | `finance/serializers.py::InvoiceSerializer` | `finance/services.py::create_invoice_for_booking` | `finance.Invoice` |
| Payments | `pages/BillingPage.jsx` | `POST invoices/{id}/payments/` | `InvoiceViewSet.payments` | `PaymentSerializer` | `finance/services.py::record_payment` | `finance.Payment` |
| Demo data | - | - | `bookings/management/commands/seed_demo.py` | - | uses the real services/scheduler | all |
| Admin | - | `/admin/` | `*/admin.py` | - | read-only guards on bookings/reservations/invoices | all |

## KrishiFlow 2.0 additions
Per-module detail lives in `docs/v2/<module>.md`. Frontend routes are in `frontend/src/App.jsx`; sidebar entries in `utils/constants.js`.

| Feature | Frontend | API (`/api/v1/`) | Backend logic | Models |
|---|---|---|---|---|
| Autopilot, preview/apply, reschedule | `pages/SchedulingPage.jsx`, `components/scheduling/*` (`/scheduling`) | `scheduling/preview/`, `apply/`, `validate-move/`, `reschedule/`, `board/`, `autopilot/`, `config/`, `leaves/` | `scheduling/engine.py`, `scheduler.py`, `autopilot.py` | `Reservation`, `OperatorLeave`, `SchedulingConfig`, `SchedulePlan` |
| Request inbox, fields, groups, farmer profile | `InboxPage.jsx`, `FarmerDetailPage.jsx` (`/inbox`, `/farmers/:id`) | `requests/`, `fields/`, `farmer-groups/`, `farmers/{id}/profile/`, `bookings/{id}/confirmation-message/` | `crm/services.py` | `crm.FarmField`, `BookingRequest`, `FarmerGroup`, `GroupRate`, `DistrictLandUnit` |
| Weather and sowing window | `WeatherPage.jsx` (`/weather`) | `weather/*` | `weather/services.py` (`date_is_restricted`) | `WeatherRule`, `VillageWeather`, `FieldReadiness`, `WeatherSimulation` |
| Field map | `FieldMapPage.jsx` (`/map`) | `geo/map-overview/`, `geo/fields/{id}/`, `geo/validate-geometry/` | `geo/geometry.py`, `geo/services.py` | uses `crm.FarmField` |
| Operator PWA, verified work, fuel, sync | `OperatorWorkspacePage.jsx` (`/operator`), `ReviewQueuePage.jsx` (`/review`), `FuelPage.jsx` (`/fuel`), `public/sw.js` | `fieldwork/jobs/`, `fieldwork/sync/`, `fieldwork/executions/`, `fieldwork/fuel-logs/` | `fieldwork/services.py`, `rules.py` | `JobExecution`, `JobDowntime`, `JobPhoto`, `FuelLog`, `SyncOperation` |
| Fleet health, spare parts, breakdown recovery | `FleetHealthPage.jsx` (`/fleet`) | `fleet/*` | `fleet/services.py`, `fleet/recovery.py` | `MaintenanceOrder`, `SparePart`, `StockMovement`, `BreakdownIncident`, `RecoveryProposal`, `RecoveryItem` |
| Tool rentals | `ToolRentalsPage.jsx` (`/tools`) | `tool-units/`, `tool-rentals/`, `tool-policy/` | `toolrental/services.py`, `settlement.py` | `ToolUnit`, `ToolRental`, `DepositLedger`, `ToolPolicy` |
| Digital Khata, wages, equipment finance | `KhataPage.jsx`, `PayrollPage.jsx`, `EquipmentFinancePage.jsx` (`/khata`, `/payroll`, `/equipment-finance`) | `finance/khata/`, `finance/payroll/`, `finance/assets/`, `finance/emis/`, `finance/subsidy-claims/` | `finance/khata.py`, `payroll.py`, `assets.py` | `InvoiceLine`, `CreditNote`, `ReminderLog`, `PayPeriod`, `WageEntry`, `EquipmentAsset`, `EmiPayment`, `SubsidyClaim` |
| Dashboard ranges, analytics, Action centre | `DashboardPage.jsx`, `AnalyticsPage.jsx`, `ActionCenterPage.jsx` (`/`, `/analytics`, `/actions`) | `dashboard/?range=`, `analytics/*`, `actions/*` | `analytics/profitability.py`, `ranges.py`, `actions.py`, `exports.py` | `analytics.AlertState` |
| Simulator | `SimulatorPage.jsx` (`/simulator`) | `simulator/scenarios/`, `run/`, `runs/`, `reset/` | `simulator/core.py`, `registry.py`, `s1_monsoon.py` ... `s6_payments.py` | `SimulationRun` |
| Global search, command palette | `components/global/*` (Ctrl/Cmd+K) | `search/?q=` | `search/services.py` | - |
| Seeding and audit | - | - | `config/management/commands/seed_all.py`, `seed_scale.py`, `check_demo_consistency.py`, `seed_platform.py`; per-app `seed_*` | - |
