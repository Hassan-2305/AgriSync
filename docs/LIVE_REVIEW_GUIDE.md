# Live Review Guide - KrishiFlow

Written for someone comfortable with React and Python but new to Django / REST. Compose services: **db**, **backend**, **frontend**.
URLs: app http://localhost:5180 · API http://localhost:8010/api/v1/ · Swagger http://localhost:8010/api/docs/ · Admin http://localhost:8010/admin/ · Postgres on host port 5440.
Dev logins (development only): `manager / Krishi@123` (also Django-admin superuser), `operator1 / Krishi@123`.

## 1. Architecture
```
Browser (React, Vite)  --/api/*-->  Vite dev proxy  -->  Django + DRF (backend:8000)  -->  PostgreSQL (db:5432)
```
Modular monolith: one Django project (`backend/config`) containing small apps. Each app owns its tables.

| App | Owns |
|---|---|
| `accounts` | custom `User` (role), JWT login, role permissions |
| `farmers` | `Village`, `LandUnit`, `Farmer` |
| `equipment` | `Equipment` (+ tractor compatibility), `Operator` |
| `bookings` | `Service` (price list), `Booking`, status rules in `services.py` |
| `scheduling` | `Reservation`, the greedy `scheduler.py` |
| `finance` | `Invoice`, `Payment`, `services.py` |
| `dashboard` | read-only aggregate API |

## 2. Django project vs app
A **project** (`config/`) is the whole site: `settings.py`, root `urls.py`. An **app** is a reusable folder with `models.py`, `views.py`, ... listed in `INSTALLED_APPS`. `config/api_urls.py` lists every `/api/v1/` route.

## 3. How a request travels (example: `POST /api/v1/bookings/{id}/schedule/`)
React `bookings.js` service (axios) -> Vite proxy -> `config/urls.py` -> `config/api_urls.py` (router) -> `BookingViewSet.schedule` (`bookings/views.py`) -> `scheduler.allocate_booking` (`scheduling/scheduler.py`) -> ORM -> PostgreSQL -> serializer (`BookingSerializer`) -> JSON back.

## 4. Who does what
- **urls** map a path to a view. **Views/ViewSets** handle HTTP, permissions, filters. **Serializers** validate input and shape output. **services.py / scheduler.py** hold business rules (status transitions, pricing, allocation, invoicing, payments). **Models** describe tables and constraints. Rule of thumb: views are thin, rules live in services.

## 5. Authentication
`POST /api/v1/auth/login/` (`accounts/views.py::LoginView`, SimpleJWT) returns `access` (30 min), `refresh` (1 day) and the user. The frontend sends `Authorization: Bearer <access>` (`frontend/src/services/api.js`), refreshes once on a 401 and logs out if that fails. Roles: `accounts/permissions.py::ManagerOrOperatorReadOnly` is the default for all endpoints (operators: read-only + `start`/`complete` on jobs assigned to them; finance is `IsManager`). The backend is the real enforcement.

## 6. ORM -> SQL
`Farmer.objects.filter(village__name="Mhow").count()` becomes `SELECT COUNT(*) ... JOIN farmers_village ...`. See it: in shell, `print(qs.query)`.

## 7. Migrations
Edit `models.py` -> `docker compose exec backend python manage.py makemigrations <app>` -> `... migrate`. Files live in `<app>/migrations/`; `showmigrations`, `sqlmigrate scheduling 0001` show status/SQL.

## 8. Foreign keys
`ForeignKey(..., on_delete=PROTECT)` forbids deleting a farmer who has bookings (history is never cascaded away). Reverse access: `farmer.bookings.all()` (`related_name`). One-to-one: `booking.invoice`.

## 9-10. Scheduling and double-booking prevention
See `docs/SCHEDULER_GUIDE.md`: greedy earliest-slot allocation + row locks + PostgreSQL exclusion constraints (`scheduling/models.py::Reservation.Meta.constraints`).

## 11. Transactions
`transaction.atomic()` makes a block all-or-nothing. Used in `allocate_booking`, `complete_booking`, `record_payment`, `cancel_booking`. `select_for_update()` locks rows until the block ends. Test: `scheduling/tests.py::test_allocation_is_atomic_if_saving_fails_half_way`.

## 12. Invoices and payments
`bookings/services.py::complete_booking` -> `finance/services.py::create_invoice_for_booking` (total = confirmed quantity x `Booking.agreed_rate`; `OneToOne(booking)` blocks duplicates; retry returns the same invoice). `record_payment` locks the invoice, rejects `<= 0` or overpayment, updates `amount_paid` and status (`unpaid/partial/paid`).

## 13. Dashboard
`dashboard/services.py::build_dashboard` - plain aggregate queries (`Count`, `Sum`, `TruncDate`). Invoiced = sum of invoice totals; collected = sum of `amount_paid`; outstanding = difference.

## 14. Swagger
Open /api/docs/ -> **Authorize** -> paste the `access` token from `POST /auth/login/` (try it out there) -> try any endpoint. Raw schema: /api/schema/.

## 15. Django admin
/admin/ (manager / Krishi@123). Edit **Services** prices, equipment status, farmers. Bookings, reservations, invoices, payments are read-only or restricted on purpose (they must change through services so invariants hold).

## 16. Django shell
```bash
docker compose exec backend python manage.py shell
>>> from farmers.models import Farmer
>>> Farmer.objects.count()
>>> f = Farmer.objects.get(phone="9810570168"); f.notes = "VIP"; f.save()
```

## 17. psql
```bash
docker compose exec db psql -U krishiflow -d krishiflow
\dt            -- tables       \d bookings_booking   -- columns
SELECT status, count(*) FROM bookings_booking GROUP BY status;
```

## 18-19. Containers, logs, restarts
```bash
docker compose up -d                 # start everything
docker compose ps                    # status
docker compose logs -f backend       # follow logs (also: frontend, db)
docker compose restart backend       # restart one service
docker compose exec backend bash     # shell inside the backend container
docker compose exec backend python manage.py test          # run tests
docker compose exec backend python manage.py seed_demo     # (re)seed, idempotent
docker compose down                  # stop (data kept)   |   docker compose down -v   # stop AND wipe database
```
Backend and frontend hot-reload from the mounted folders - no rebuild after code edits. Rebuild only after changing `requirements.txt` / `package.json`: `docker compose build backend` / `frontend`.

## 20. Recovering from a failed change
1. Read the error: `docker compose logs --tail 50 backend`.
2. Undo code: `git diff` then `git checkout -- <file>` (or `git stash`).
3. Bad migration: `docker compose exec backend python manage.py migrate <app> <previous_number>` then delete the new migration file.
4. Database messed up: `docker compose down -v && docker compose up -d` (fresh DB + auto re-seed).
5. Frontend blank: check the browser console and `docker compose logs frontend`.
