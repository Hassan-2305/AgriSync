# Finance (V2): Digital Khata, invoices, wages, equipment finance

All data below is computed from real rows. Demo data (`manage.py seed_finance`) is synthetic.

## What it does
- **Digital Khata** (`/khata`, `?farmer=<id>`): per-farmer ledger = invoices (debit), cash/UPI payments and credit notes (credit),
  plus tool-rental receivables from `toolrental.services.ledger_entries(farmer)` (merged if that module provides it). Running balance,
  due dates, overdue flags, village-wise dues, consolidated statement (JSON + print / Save as PDF via a print-only document in a hidden iframe,
  no PDF library), reminder drafts in Hindi + English with copy and `wa.me` link.
- **UPI is only recorded**: staff type the UTR/reference; KrishiFlow never processes or verifies UPI. Labelled in the UI and on print-outs.
- **Reminders are drafts**: nothing is sent. "I sent this myself" writes a `ReminderLog` row (channel = manual).
- **Invoices**: `total = base + extra - discount + tax - credited` (DB check constraint) and `paid <= total` (existing). Extra charges and
  discounts are immutable `InvoiceLine` rows (reason + authorised user); corrections are immutable `CreditNote` rows (cannot exceed outstanding).
  Historical amounts are never edited. Tax defaults to 0% with the note "Agricultural machine hire for farming - no GST applied (default
  configuration)"; configurable via `FinanceSetting.default_tax_rate` or per-service `TaxConfig`. We make no legal claim beyond that default.
  Due date = invoice date + `default_credit_days` (30). "Pays after harvest" sets `deferred_until_harvest` + `expected_payment_date`.
- **Payment safety**: row lock per invoice, overpayment rejected, optional `idempotency_key` (unique) so a repeat submission returns the
  first payment (HTTP 200, `replayed: true`). Farmer-level payment (`/finance/khata/<id>/payments/`) is applied oldest-invoice-first.
- **Wages** (`/payroll`): `PayPeriod` -> generate (idempotent) -> approve -> pay. `WageEntry` has a DB unique constraint (operator, booking),
  so one approved work record can never be paid twice, even across periods. Hours come from `booking.execution.approved_hours` when the
  field-ops model exists, else `actual_end - actual_start`. Overtime: hours beyond `overtime_after_hours_per_day` (8) per operator per day at
  `overtime_multiplier` (1.5), Decimal arithmetic. Operators without a wage rate are skipped with a reason. Manager-only.
- **Equipment finance** (`/equipment-finance`): `EquipmentAsset` + generated `EmiPayment` schedule (month-end clamped), upcoming/overdue EMIs,
  `SubsidyClaim` with document checklist and status history (draft > applied > under review > approved > received, or rejected).
  Expected amount = percent x eligible cost; 40% is a configurable EXAMPLE, not an entitlement.

## Endpoints (all manager-only, operators get 403)
`/invoices/` (+ `payments/`, `lines/`, `credit-notes/`, `terms/`, `summary/`, `?overdue=1`), `/finance/khata/`, `khata/villages/`,
`khata/<farmer>/` (+ `statement/?date_from&date_to`, `reminder/` GET draft / POST log, `payments/`), `/finance/payroll/periods/`
(+ `summary/ generate/ approve/ pay/`), `/finance/payroll/operators/<id>/earnings/`, `/finance/assets/` (+ `generate-schedule/`),
`/finance/emis/<id>/mark-paid/`, `/finance/obligations/?days=30`, `/finance/subsidy-claims/` (+ `advance/`, `document/`), `/finance/settings/`.

## Demo
`docker compose exec backend python manage.py seed_finance` (after `seed_demo`): due dates (some overdue), two deferred-until-harvest invoices,
a credit note, reminder logs, a pay period with wage entries from completed jobs, a tractor loan (mostly repaid, one overdue EMI) and a new
harvester with an "applied" 40% example claim (2 of 5 documents received). Then open Billing > an invoice, Khata, Wages, Equipment finance.

## Limitations (honest)
- Village dues cover job invoices only; tool-rental dues show in each farmer's ledger and balance.
- Wage overtime is split per job in generation order; if earlier same-day jobs are generated in a later run they are not re-split.
- No refunds module: a credit note can only reduce what is still outstanding.
- Reminders are never sent automatically; there is no SMS/WhatsApp integration.
- EMI "overdue" status is updated when the page/API reads obligations (no background job).
- Subsidy tracking does not verify eligibility, nor does it file anything with a scheme authority.
- Invoice print shows the recorded field basis only if `booking.execution` exposes known fields (meter_start/end, approved_hours, downtime_hours...).
- Not verified: print dialog output on real printers; screenshots were checked at 1440 and 390 only (disk filled up during testing).
