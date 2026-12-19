# Tool rentals (small tools): checkout, return, settlement

Scene from the problem statement ("Whitefly in August"): forty farmers want a battery sprayer, one brings it back 3 days late with a cracked tank, another keeps a pump a week and stops answering. Tools are rented at Rs 300/day against a Rs 1,000 deposit. Late days are charged on their own, damage comes out of the deposit, the rest is returned. Staff must always know which tool is with whom.

All demo data is synthetic (`seed_toolrental`, farmers come from `seed_demo`).

## Models (`backend/toolrental`)
- `ToolPolicy` (single row, edit in Django admin): deposit (default 1000), late-rate multiplier (1.00), minimum billable days (1), grace hours (0), review-after days (5), max photo MB. Nothing is hardcoded in logic.
- `ToolUnit`: individually identified tool (SPR-07, PMP-03), status available / reserved / checked_out / damaged / under_repair / lost. `overdue` is NOT stored: it is derived at read time from the open rental (`display_status`). Daily rate blank = price of the `small-tools` service.
- `ToolRental`: rate and deposit are snapshots at checkout; condition + notes out and back; damage assessment; frozen settlement JSON; `balance_due`. A partial `UniqueConstraint` allows only one open/unreachable rental per tool, plus a row lock in `checkout_tool`, so two counters cannot hand out the same tool.
- `ToolRentalPhoto`: checkout / return / damage photos (JPEG/PNG/WebP, <= 5 MB, validated).
- `DepositLedger`: deposit_in, rental_charge_applied, late_charge_applied, damage_deduction, refund, deposit_forfeit, balance_due, balance_payment. A deposit is a liability until applied; only rental + late charges count as revenue (`GET /tool-rentals/summary/`).

## Settlement policy (engine: `settlement.py`, pure Decimal)
1. Agreed period = checkout until the END of the expected-return date. Agreed days = started 24h blocks, minimum 1.
2. Rental = days kept (started 24h blocks, min 1) capped at the agreed days, times the daily rate. Early return charges only days used.
3. Late days = started 24h blocks after the due moment (+ grace). Billed on their own line at daily rate x multiplier. They never overlap rental days.
4. Damage = amount a manager authorises; never negative; capped at the tool's replacement value when known.
5. Deposit applied = min(deposit held, total charges). The rest of the deposit is refunded; charges above the deposit become `balance_due` (a farmer receivable, payable in parts).
6. Write-off (manager, tool never returns): whole deposit retained, rental + late days to that day and any loss amount charged, remainder above the deposit stays owed.
Every preview returns "why this amount" sentences.

### Worked example (numbers produced by the engine; also asserted in `tests.py`)
Sprayer, Rs 300/day, deposit Rs 1,000, checked out Mon 09:00, promised back that day (1 agreed day, due Tue 00:00).
- Back Thu 08:00 (56 h after due = 3 started days), cracked tank, manager authorises Rs 400:
  rental 1 x 300 = 300; late 3 x 300 = 900; damage 400; total 1,600; deposit applied 1,000; refund 0; farmer owes 600. Revenue recognised 1,200.
- Back on time with the same cracked tank: 300 + 400 = 700; refund 300.
- Boundaries: back exactly at due moment = 0 late days; one minute later = 1; 7 days overdue = 7.

## Endpoints (`/api/v1/`)
`tool-units/` (board, `history`, manager `set-status`), `tool-rentals/` (POST = checkout, multipart photos), `tool-rentals/who-has-what/`, `{id}/return/`, `{id}/settlement-preview/`, `{id}/settle/` (idempotent), `{id}/pay-balance/`, `{id}/mark-unreachable/`, `{id}/write-off/`, `{id}/chase/` (draft Hindi/English text, tel + WhatsApp links; nothing is sent), `tool-rentals/summary/`, `tool-policy/`.
Permissions: manager and operator may check out, record returns, chase. Settlement preview, settle, damage amounts, refunds, balance payments, write-off, summary and money fields are manager-only (enforced in views and serializers).

## For other modules
- `toolrental.services.ledger_entries(farmer) -> list[dict(date, type, ref, debit, credit, description)]`. debit = farmer owes (charges, and refund/retained deposit which reverses the deposit); credit = farmer paid (deposit, balance payments). Only settled / written-off rentals appear (an open deposit is a liability, not a farmer balance); a rental's rows net to the balance still owed.
- `toolrental.services.record_payment(rental_id, amount, method, reference)`.

## Demo
`docker compose exec -T backend python manage.py seed_toolrental` (12 units: 3 available, 5 out on time, SPR-04 3 days late, PMP-02 7 days late and marked unreachable, SPR-05 returned 3 days late with a cracked tank, settled, Rs 400 still owed, SPR-06 under repair). Open /tools: board, "Who has what" (Chase), Return PMP-02 to see the live preview, Write-off review.

## Limitations
- No tool reservation workflow (status `reserved` can be set by a manager only). No stock of spare parts or tool rent bookings through the machine scheduler.
- Photos are stored on local disk (`MEDIA_ROOT`); no image compression. The app never sends SMS/WhatsApp, it only prepares text and links.
- The write-off policy (retain whole deposit) is a business decision encoded as the default; change it in `services.write_off`.
- Khata shows refunds as debits (accounting reversal), which differs from a reading of "credit = refunded".
