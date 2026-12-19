# Live Coding Exercises (practice - NOT implemented in the app)

Run backend commands as `docker compose exec backend <cmd>`. Do practice on a branch (`git checkout -b practice`) and undo with `git checkout -- .`.
Migration needed? = whether you must run `makemigrations && migrate`.

## 1. Add an email field to farmers
- **Files**: `backend/farmers/models.py`, `backend/farmers/serializers.py` (`fields` list), `backend/farmers/admin.py`.
- **Existing**: `Farmer` is a model; `FarmerSerializer.Meta.fields` controls which columns the API exposes.
- **Change**: model `email = models.EmailField(blank=True)`; add `"email"` to `fields`.
- **Migration**: yes. **Test**: `PATCH /api/v1/farmers/1/ {"email":"a@b.com"}` in Swagger. **Expected**: response contains `"email":"a@b.com"`; column appears in `\d farmers_farmer`.

## 2. Filter farmers by village
- Already implemented: `FarmerFilter` in `farmers/views.py`. **Show**: `GET /api/v1/farmers/?village=3`. Explain `filterset_class`. To filter by village *name*: add `village_name = filters.CharFilter(field_name="village__name", lookup_expr="iexact")` to `FarmerFilter`. No migration. Expected: only farmers of that village.

## 3. Add a new equipment category
- **Files**: `backend/equipment/models.py` (`Category`), `frontend/src/utils/constants.js` (category labels).
- **Change**: `PLOUGH = "plough", "Plough"`. Choices are validated by serializers; `ArrayField`/`CharField` choices need only a migration for state. **Migration**: yes (choices change). **Test**: POST equipment with `"category":"plough"`. **Expected**: 201; filter `?category=plough` works.

## 4. Add a new booking status
- **Files**: `bookings/models.py` (`Booking.Status`), `bookings/services.py` (`ALLOWED_TRANSITIONS`), frontend status map in `utils/constants.js`.
- **Change**: `ON_HOLD = "on_hold", "On hold"`; add `PENDING: {..., ON_HOLD}` and `ON_HOLD: {PENDING, CANCELLED}`; add a `hold` action in `bookings/views.py` calling a new service function that uses `ensure_transition`. **Migration**: yes. **Test**: POST `/bookings/{id}/hold/` on a pending booking. **Expected**: status `on_hold`; invalid transitions return 409.

## 5. Reject negative acreage
- Already rejected in two places: `FarmerSerializer.validate_land_area` and `BookingWriteSerializer.quantity (min_value=0.01)`. **Exercise**: show it, then add the same to `Equipment.engine_hours` (`EquipmentSerializer.validate`). No migration. **Test**: POST farmer with `"land_area":"-3"`. **Expected**: 400 `{"error":{"code":"validation_error","message":"land_area: Land area cannot be negative."}}`.

## 6. Apply a 10% discount above five acres
- **File**: `backend/bookings/services.py::compute_pricing` (estimate) and `finance/services.py::create_invoice_for_booking` (final bill).
- **Existing**: amount = `money(quantity * rate)`.
- **Change** (in both places): `if service.billing_unit == "acre" and quantity > 5: amount = money(amount * Decimal("0.90"))`. Better: put a helper `apply_discount(service, quantity, amount)` in `bookings/services.py` and call it from both. No migration. **Test**: `GET /bookings/estimate/?service=<seed>&quantity=6`. **Expected**: `5400 -> 4860`.

## 7. Change scheduling priority
- **File**: `backend/scheduling/scheduler.py`. **Existing**: `allocate_pending_bookings` orders by `created_at` (FCFS); `resource_rank` prefers the least-booked resource.
- **Change A (queue)**: `order_by("requested_date", "created_at")` = earliest needed first. **Change B (resource)**: `return (getattr(resource, "code", resource.name),)` = always lowest code. No migration. **Test**: `docker compose exec backend python manage.py test scheduling` and click *Run automatic allocation*. **Expected**: different resource/ordering in results; tests that assert FCFS (`test_batch_run_is_first_come_first_served`) will need updating - mention that.

## 8. Add a new dashboard statistic
- **Files**: `backend/dashboard/services.py::build_dashboard` (`totals`), `frontend/src/pages/DashboardPage.jsx`.
- **Change**: `"operators_active": Operator.objects.filter(is_active=True).count()` in `totals`; render it. No migration. **Test**: `GET /api/v1/dashboard/`. **Expected**: new key; UI shows the number.

## 9. Filter equipment by availability
- **File**: `backend/equipment/views.py` (`filterset_fields = ["category","status"]`). `?status=available` already works. **Exercise** "free right now": use a `FilterSet` with `available_now = filters.BooleanFilter(method=...)` excluding equipment having a reservation with `start <= now < end`. No migration. **Test**: `/equipment/?available_now=true`. **Expected**: in-use machines missing from the list.

## 10. Prevent invalid booking cancellation
- **File**: `bookings/services.py` (`ALLOWED_TRANSITIONS`, `cancel_booking`). Already blocked for in-progress/completed (409). **Exercise**: forbid cancelling within 2 hours of start: in `cancel_booking`, `if booking.scheduled_start and booking.scheduled_start - timezone.now() < timedelta(hours=2): raise BusinessError("Too late to cancel", code="too_late")`. No migration. **Expected**: 409 with that message.

## 11. Add a new API endpoint
- **Example**: `GET /api/v1/farmers/{id}/summary/`. In `farmers/views.py` add `@action(detail=True, methods=["get"]) def summary(self, request, pk=None): farmer = self.get_object(); return Response({"bookings": farmer.bookings.count(), "area_acres": farmer.area_acres})`. The router registers it automatically. No migration. **Expected**: appears in Swagger and returns JSON.

## 12. Change a frontend table column
- **File**: `frontend/src/pages/FarmersPage.jsx` (table header + cell). Example: show phone before village, or add `area_acres`. No backend change. **Test**: save, browser hot-reloads. **Expected**: column visible.

## 13. Add a frontend search filter
- **File**: `frontend/src/pages/FarmersPage.jsx` already debounces `search` into `?search=`; add a second control (e.g. a land-area select) stored in state and passed in the params object of `farmers.list(params)`; support it in `FarmerFilter` on the backend (`area_acres__gte`). **Expected**: network tab shows the new query param; list narrows.

## 14. Modify a record through the Django shell
```python
from equipment.models import Equipment
e = Equipment.objects.get(code="ST-07"); e.status = "maintenance"; e.save()
```
No migration. **Expected**: dashboard alert "ST-07 is under maintenance" appears.

## 15. Modify a record using SQL
```sql
UPDATE equipment_equipment SET status='available', notes='' WHERE code='ST-07';
```
Run via `docker compose exec db psql -U krishiflow -d krishiflow`. **Expected**: `UPDATE 1`; UI shows change on refresh. **Explain**: this bypassed Django validation; constraints still apply.
