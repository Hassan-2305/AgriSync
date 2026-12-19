# Database Guide

PostgreSQL 16, managed through Django migrations. Connect: `docker compose exec db psql -U krishiflow -d krishiflow`
(from your host: `psql -h localhost -p 5440 -U krishiflow krishiflow`, password in `.env`).

## ER diagram (implemented models)
```mermaid
erDiagram
  USER ||--o| OPERATOR : "operator_profile"
  VILLAGE ||--o{ FARMER : has
  LANDUNIT ||--o{ FARMER : "measured in"
  FARMER ||--o{ BOOKING : places
  SERVICE ||--o{ BOOKING : "priced by"
  BOOKING ||--o{ RESERVATION : holds
  EQUIPMENT ||--o{ RESERVATION : "reserved in"
  OPERATOR ||--o{ RESERVATION : "assigned in"
  EQUIPMENT }o--o{ EQUIPMENT : "compatible_tractors"
  BOOKING ||--o| INVOICE : "billed by"
  FARMER ||--o{ INVOICE : owes
  INVOICE ||--o{ PAYMENT : receives
  FARMER ||--o{ FARMFIELD : owns
  VILLAGE ||--o{ FARMFIELD : "located in"
  FARMFIELD ||--o{ BOOKING : "worked on"
  FARMER ||--o{ BOOKINGREQUEST : "may link"
  BOOKINGREQUEST ||--o| BOOKING : "converted to"
  FARMERGROUP ||--o{ GROUPRATE : "agreed rates"
  FARMERGROUP }o--o{ FARMER : "members"
  BOOKING ||--o| JOBEXECUTION : "recorded by"
  JOBEXECUTION ||--o{ JOBDOWNTIME : has
  JOBEXECUTION ||--o{ JOBPHOTO : has
  EQUIPMENT ||--o{ FUELLOG : "fuelled"
  EQUIPMENT ||--o{ BREAKDOWNINCIDENT : "breaks down"
  BREAKDOWNINCIDENT ||--o{ RECOVERYPROPOSAL : "proposes"
  RECOVERYPROPOSAL ||--o{ RECOVERYITEM : contains
  EQUIPMENT ||--o{ MAINTENANCEORDER : serviced
  SPAREPART ||--o{ STOCKMOVEMENT : moves
  TOOLUNIT ||--o{ TOOLRENTAL : "rented as"
  FARMER ||--o{ TOOLRENTAL : holds
  TOOLRENTAL ||--o{ DEPOSITLEDGER : "deposit entries"
  INVOICE ||--o{ INVOICELINE : "extra lines"
  INVOICE ||--o{ CREDITNOTE : corrected
  PAYPERIOD ||--o{ WAGEENTRY : pays
  OPERATOR ||--o{ WAGEENTRY : earns
  EQUIPMENTASSET ||--o{ EMIPAYMENT : schedules
  EQUIPMENTASSET ||--o{ SUBSIDYCLAIM : claims
  OPERATOR ||--o{ OPERATORLEAVE : "on leave"
```

## Tables (Django `app_model`)
| Table | PK | Foreign keys (all `PROTECT` unless noted) | Key constraints / indexes |
|---|---|---|---|
| `accounts_user` | id | - | role (`manager`/`operator`) |
| `farmers_village` | id | - | `name` unique |
| `farmers_landunit` | id | - | `code` unique, `acres_per_unit > 0` check |
| `farmers_farmer` | id | village, land_unit | `phone` unique, `land_area >= 0`, indexes on village / is_active |
| `equipment_equipment` | id | - | `code` unique, index (category, status) |
| `equipment_equipment_compatible_tractors` | id | from_equipment, to_equipment | M2M: attachment -> tractor |
| `equipment_operator` | id | user (`SET NULL`, one-to-one) | `shift_start < shift_end` check; `skills` is a Postgres array |
| `bookings_service` | id | - | `code` unique, `unit_price > 0` |
| `bookings_booking` | id | farmer, service | `reference` unique, `quantity > 0`, index (status, requested_date) |
| `scheduling_reservation` | id | booking (`CASCADE`), equipment, operator | exactly-one-resource check, `start < end` check, **two exclusion constraints** |
| `finance_invoice` | id | booking (**one-to-one**, unique), farmer | `reference` unique, `0 <= amount_paid <= total_amount` |
| `finance_payment` | id | invoice | `amount > 0` |

Money columns are `numeric(12,2)` (Python `Decimal`), never floats.

## Example ORM <-> SQL
```python
# Outstanding dues per farmer
Invoice.objects.values("farmer__name").annotate(due=Sum(F("total_amount") - F("amount_paid"))).filter(due__gt=0)
```
```sql
SELECT f.name, SUM(i.total_amount - i.amount_paid) AS due
FROM finance_invoice i JOIN farmers_farmer f ON f.id = i.farmer_id
GROUP BY f.name HAVING SUM(i.total_amount - i.amount_paid) > 0;
```
```python
Reservation.objects.filter(equipment__code="TR-01", end__gt=now())      # upcoming jobs for a tractor
```
```sql
SELECT r.start, r."end", b.reference FROM scheduling_reservation r
JOIN equipment_equipment e ON e.id = r.equipment_id JOIN bookings_booking b ON b.id = r.booking_id
WHERE e.code = 'TR-01' AND r."end" > now() ORDER BY r.start;
```
```sql
-- fleet status
SELECT category, status, count(*) FROM equipment_equipment GROUP BY 1,2 ORDER BY 1,2;
-- pending queue, oldest first
SELECT reference, requested_date, created_at FROM bookings_booking WHERE status='pending' ORDER BY created_at;
```

## Inspecting
`\dt` (tables) · `\d scheduling_reservation` (columns + constraints) · `\di` (indexes) · `\x` (expanded output).

## Insert / update / select demo records (safe examples)
```sql
INSERT INTO farmers_village (name, distance_km) VALUES ('Demo Village', 10);
UPDATE equipment_equipment SET notes = 'checked by reviewer' WHERE code = 'ST-07';
SELECT id, name, phone FROM farmers_farmer ORDER BY id DESC LIMIT 5;
```

## Why direct SQL can bypass validation - and what still protects you
SQL skips serializers, `services.py` rules, signals and `Farmer.save()` (which computes `area_acres`). Examples of damage:
`UPDATE bookings_booking SET status='completed'` leaves reservations and no invoice; changing `finance_invoice.amount_paid` without a `finance_payment` row breaks the books.
What the **database itself** still refuses: overlapping reservations, `amount_paid > total_amount`, non-positive payments, a second invoice per booking, duplicate codes/phones.
**Safe changes**: use the API / admin / `python manage.py shell` (calls the same code), and for schema changes edit `models.py` -> `makemigrations` -> `migrate`. Back up first: `docker compose exec db pg_dump -U krishiflow krishiflow > backup.sql` (do not commit dumps).

## KrishiFlow 2.0 tables and constraints
Run `\dt` for the full list; the notable additions (Django `app_model`) and the rules the database itself enforces:

| Table | Notable constraints / indexes |
|---|---|
| `scheduling_operatorleave` | `start_date <= end_date` check |
| `scheduling_schedulingconfig` | single row (id = 1, forced in `save()`) |
| `scheduling_scheduleplan` | stored preview (JSON items/result); status proposed / applied / discarded |
| `crm_farmfield` | `declared_acres > 0`; area stored as original value/unit plus an acre snapshot |
| `crm_fieldcroprecord` | unique (field, season, year) |
| `crm_districtlandunit` | unique (district, unit); factor > 0 |
| `crm_groupmembership`, `crm_grouprate` | unique (group, farmer); price > 0; `valid_to >= valid_from` |
| `crm_bookingrequest` | one-to-one `converted_booking`; quantity null or > 0 |
| `weather_weatherrule` | threshold > 0; accumulation 1-30 days |
| `weather_villageweather` | one row per village (cache) |
| `fieldwork_jobexecution` | one per booking; `meter_end >= meter_start`; acres > 0; `end_at > start_at` |
| `fieldwork_fuellog` | litres, price, total > 0 |
| `fieldwork_syncoperation` | unique `op_id` (idempotent offline sync) |
| `fleet_sparepart` | `stock >= 0` |
| `fleet_stockmovement` | non-zero quantity; sign matches kind |
| `fleet_breakdownincident` | partial unique: one non-resolved incident per machine; lat/lon ranges |
| `fleet_recoveryitem` | unique (proposal, booking) |
| `toolrental_toolrental` | partial unique: one open rental per tool; rate > 0; amounts non-negative |
| `toolrental_depositledger` | amount > 0 (append-only ledger of deposit/charge/refund entries) |
| `finance_invoice` (extended) | `total = base + extra - discount + tax - credited` check; components non-negative |
| `finance_invoiceline`, `finance_creditnote` | immutable rows (`ImmutableModel`); amount > 0 |
| `finance_wageentry` | unique (operator, booking): a work record is never paid twice |
| `finance_payperiod` | unique (start, end); `start <= end` |
| `finance_emipayment` | unique (asset, sequence) |
| `finance_subsidyclaim` | percent 0-100 |
| `analytics_alertstate` | stores only manager decisions on alerts (snooze needs an until-time) |
| `simulator_simulationrun` | stored results of rolled-back runs |

Direct SQL still bypasses services (for example payments should go through the API so ledgers, row locks and idempotency keys apply); the constraints above are what the database refuses regardless.
