"""
Tool-rental settlement engine. PURE: no database access, only Decimal maths on plain values.

POLICY (also shown to staff as 'why this amount' lines and in docs/v2/toolrental.md)
  1. Agreed period: from checkout until the END of the expected-return date (local midnight after it).
     Agreed days = started 24h blocks of that period, minimum `min_billable_days`.
  2. Rental charge = days actually kept (started 24h blocks since checkout, min `min_billable_days`),
     CAPPED at the agreed days, x daily rate.  Returning early charges only the days used.
  3. Late days = started 24h blocks AFTER the due moment (+ optional grace hours). They are charged on
     their own line at daily rate x late-rate multiplier and never overlap the rental days.
  4. Damage = the amount a MANAGER authorised (never negative, never above the tool's replacement
     value when one is known). Damage is recovered from the deposit.
  5. Deposit applied = min(deposit held, total charges). Remaining deposit is refunded.
     Charges above the deposit become an outstanding balance (a farmer receivable).
  6. Deposits are a liability, not revenue: only rental + late charges are recognised as revenue.
"""
import math
from dataclasses import dataclass, field
from datetime import datetime, time, timedelta
from decimal import ROUND_HALF_UP, Decimal

from django.utils import timezone

ZERO = Decimal("0.00")
DAY = timedelta(hours=24)


def money(value):
    return Decimal(value).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def started_days(delta: timedelta) -> int:
    """Number of STARTED 24h blocks in a duration (0 for zero/negative)."""
    if delta <= timedelta(0):
        return 0
    return math.ceil(delta / DAY)


def due_moment(expected_return_date):
    """Start of the day after the expected-return date, in the project time zone."""
    return timezone.make_aware(datetime.combine(expected_return_date + timedelta(days=1), time.min))


@dataclass
class Policy:
    deposit_amount: Decimal = Decimal("1000.00")
    late_rate_multiplier: Decimal = Decimal("1.00")
    min_billable_days: int = 1
    grace_hours: int = 0


def overdue_days(expected_return_date, now, grace_hours=0) -> int:
    """Days overdue at `now` for a tool that has not come back (0 when not yet overdue)."""
    return started_days(now - (due_moment(expected_return_date) + timedelta(hours=grace_hours)))


def agreed_days(checkout_at, expected_return_date, min_days=1) -> int:
    return max(min_days, started_days(due_moment(expected_return_date) - checkout_at))


@dataclass
class Line:
    code: str
    label: str
    amount: Decimal
    quantity: Decimal = Decimal("1")
    unit_amount: Decimal = ZERO
    note: str = ""

    def as_dict(self):
        return {"code": self.code, "label": self.label, "amount": self.amount, "quantity": self.quantity,
                "unit_amount": self.unit_amount, "note": self.note}


@dataclass
class Settlement:
    lines: list = field(default_factory=list)
    agreed_days: int = 0
    days_kept: int = 0
    rental_days: int = 0
    late_days: int = 0
    rental_charge: Decimal = ZERO
    late_charge: Decimal = ZERO
    damage_charge: Decimal = ZERO
    total_charges: Decimal = ZERO
    deposit_held: Decimal = ZERO
    deposit_applied: Decimal = ZERO
    refund_due: Decimal = ZERO
    outstanding: Decimal = ZERO
    revenue_recognised: Decimal = ZERO
    explanation: list = field(default_factory=list)

    def as_dict(self):
        d = {k: v for k, v in self.__dict__.items() if k != "lines"}
        d["lines"] = [line.as_dict() for line in self.lines]
        return d


def compute_settlement(*, daily_rate, checkout_at, expected_return_date, returned_at, deposit_held,
                       damage_amount=0, replacement_value=None, policy: Policy = None) -> Settlement:
    policy = policy or Policy()
    rate = money(daily_rate)
    deposit_held = money(deposit_held)
    due = due_moment(expected_return_date)

    agreed = agreed_days(checkout_at, expected_return_date, policy.min_billable_days)
    kept = max(policy.min_billable_days, started_days(returned_at - checkout_at))
    rental_days = min(kept, agreed)
    late_days = started_days(returned_at - (due + timedelta(hours=policy.grace_hours)))

    rental_charge = money(rate * rental_days)
    late_rate = money(rate * policy.late_rate_multiplier)
    late_charge = money(late_rate * late_days)

    damage = money(max(Decimal(damage_amount or 0), 0))
    capped = False
    if replacement_value is not None and damage > money(replacement_value):
        damage, capped = money(replacement_value), True

    total = rental_charge + late_charge + damage
    applied = min(deposit_held, total)
    refund = deposit_held - applied
    outstanding = total - applied

    s = Settlement(agreed_days=agreed, days_kept=kept, rental_days=rental_days, late_days=late_days,
                   rental_charge=rental_charge, late_charge=late_charge, damage_charge=damage,
                   total_charges=total, deposit_held=deposit_held, deposit_applied=applied,
                   refund_due=refund, outstanding=outstanding, revenue_recognised=rental_charge + late_charge)
    s.lines = [
        Line("rental", "Rental", rental_charge, Decimal(rental_days), rate,
             f"{rental_days} day(s) used of {agreed} agreed x {rate}"),
        Line("late", "Late days (charged separately)", late_charge, Decimal(late_days), late_rate,
             f"{late_days} day(s) after the due date x {late_rate}" if late_days else "Returned on time"),
        Line("damage", "Damage deduction", damage, Decimal(1), damage,
             "Capped at the tool's replacement value" if capped else ("Manager-authorised amount" if damage else "No damage charged")),
    ]
    s.explanation = [
        (f"Rental: {agreed} day(s) were agreed, so {rental_days} day(s) x {rate} = {rental_charge}. "
         "Days after the agreed period are counted only once, as late days below.") if kept >= agreed
        else f"Rental: returned early after {kept} of {agreed} agreed day(s); only the {rental_days} day(s) used are charged: {rental_days} x {rate} = {rental_charge}.",
        (f"Late: it was due at the end of {expected_return_date:%d %b %Y}; it came back {late_days} started day(s) late. "
         f"Late days are billed on their own line (x{policy.late_rate_multiplier} of the daily rate) and are never counted again as rental days: {late_charge}.")
        if late_days else "Late: returned on or before the due date, so no late charge.",
        f"Damage: {damage} authorised by a manager" + (" (capped at replacement value)." if capped else ".") if damage
        else "Damage: none charged.",
        f"Deposit: {deposit_held} held; {applied} is applied to the charges above.",
        f"Refund: {refund} of the deposit goes back to the farmer." if refund > 0
        else ("Outstanding: charges exceed the deposit by " + f"{outstanding}; the farmer owes this balance." if outstanding > 0
              else "Deposit exactly covers the charges: nothing to refund or collect."),
    ]
    return s
