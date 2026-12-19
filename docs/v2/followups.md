# Harvest -> straw reaper follow-up (residue management)

Problem statement: "Every harvest should be followed by a straw reaper booking" (stubble burners can lose Kisan Samman Nidhi and MSP sales).

## Flow
1. A booking whose service requires `combine_harvester` is completed (`bookings.services.complete_booking`, first real completion only).
2. `bookings.followups.recommend_followup` get_or_creates one `bookings.FollowUp` (OneToOne on the source booking):
   straw-reaper service (active service whose `required_categories` has `straw_reaper`; none -> no recommendation),
   quantity = harvested `actual_quantity` acres, date = next day, status `recommended`. A failure here never blocks completion.
3. Manager confirms or dismisses. Nothing is auto-scheduled.

## Services (`bookings/followups.py`)
- `confirm_followup(followup, user, date=None, quantity=None)`: creates the booking through `create_booking` for the same farmer and field,
  price snapshot = the service price today, links `created_booking`. Idempotent: confirming again returns the same booking.
  The API also returns an informational earliest-slot text (in-memory scheduler decision, nothing reserved).
- `dismiss_followup(followup, user, note)`. Dismissed follow-ups cannot be confirmed; confirmed ones cannot be dismissed.
- `coverage_summary()`: counts plus coverage % = acres of COMPLETED follow-up straw-reaper jobs / acres harvested. Plain arithmetic on rows, no impact claims.

## API (manager only, operators get 403)
`GET /api/v1/followups/?status=&search=`, `GET /followups/summary/`, `POST /followups/{id}/confirm/` (optional `date`, `quantity`), `POST /followups/{id}/dismiss/` (`note`).

## DB rules
One follow-up per source booking; a CHECK requires `created_booking` when status is `confirmed`; quantity > 0.

## Alert
`harvest_followup_pending` (medium) for each recommendation older than 1 day, link `/bookings?tab=followups`; clears itself once decided.

## Demo data
`python manage.py seed_followups` (idempotent; also run by `seed_all` after `seed_finance`) recommends for completed combine bookings and confirms one.

## UI
Bookings page -> "Harvest follow-ups" tab (`?tab=followups`): crop-cycle strip, coverage stats, list with Confirm / Dismiss (note).
Files: `frontend/src/components/followups/*`, `frontend/src/services/followups.js`.

## Tests
`bookings/tests_followups.py` and one alert test in `analytics/tests.py`.
