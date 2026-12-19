"""
Scenario 4 - Damaged and overdue tool (battery sprayer).

REAL code used: toolrental.services.checkout_tool / return_tool / preview_settlement / settle_rental / record_payment
(settlement maths in toolrental.settlement), finance.khata.ledger for the farmer's ledger.
Rate, deposit, late multiplier and grace come from the live ToolPolicy and the live 'small-tools' service price.
"""
from datetime import timedelta
from decimal import Decimal

from django.utils import timezone

from toolrental.models import DepositLedger, ToolPolicy, ToolUnit
from toolrental import services as tr
from toolrental.settlement import due_moment

from . import world
from .registry import SEED, P, Spec, register


def run(sim):
    p = sim.params
    pol = ToolPolicy.get()
    v = world.villages(sim)[0]
    farmer = world.farmer(sim, 1, v, "Sprayer renter", acres=6)
    tool = ToolUnit.objects.create(code="SIM-SPR-01", kind=ToolUnit.Kind.SPRAYER, name="[SIM] Battery sprayer", replacement_value=Decimal("6500"))
    sim.assume("The sprayer's replacement value (which caps the damage charge) is set to Rs 6,500 for this simulation.")
    late = p["days_late"]
    today = timezone.localdate()
    expected = today - timedelta(days=late + 1)
    checkout_at = world.at(expected, 9)
    due = due_moment(expected)
    returned_at = due + timedelta(hours=(late - 1) * 24 + 8) if late >= 1 else due - timedelta(hours=4)
    sim.event("Sprayer checked out", f"Promised back the same day ({expected:%d %b}); deposit collected", "checkout", at=checkout_at)
    rental = tr.checkout_tool(tool_id=tool.id, farmer=farmer, expected_return_date=expected, user=sim.manager, deposit_collected=p["deposit_collected"],
                              deposit_method="cash" if p["deposit_collected"] else "", now=checkout_at)
    sim.event("Return date passes", f"Due at the end of {expected:%d %b}", "due", at=due)
    rental = tr.return_tool(rental.id, user=sim.manager, return_condition="damaged" if p["damage_amount"] > 0 else "good",
                            return_notes="SIMULATED return", damage_description="Cracked tank (simulated)" if p["damage_amount"] > 0 else "",
                            returned_at=returned_at, now=returned_at + timedelta(minutes=1))
    sim.event(f"Returned {late} day(s) late" + (" with a cracked tank" if p["damage_amount"] > 0 else ""), "Counter staff record the return", "return", at=returned_at)
    preview = tr.preview_settlement(rental, damage_amount=Decimal(str(p["damage_amount"])), returned_at=returned_at)
    sim.event("Settlement preview computed", f"Total charges Rs {preview['total_charges']}", "preview", at=returned_at + timedelta(minutes=5))
    rental, settled = tr.settle_rental(rental.id, user=sim.manager, damage_amount=Decimal(str(p["damage_amount"])), damage_description="Cracked tank (simulated)" if p["damage_amount"] > 0 else None,
                                       now=returned_at + timedelta(minutes=10))
    sim.event("Manager settles", f"Deposit applied Rs {settled['deposit_applied']}, refund Rs {settled['refund_due']}, outstanding Rs {settled['outstanding']}", "settle", at=returned_at + timedelta(minutes=10))
    paid = 0
    if p["balance_payment"] > 0 and settled["outstanding"] > 0:
        pay = min(Decimal(str(p["balance_payment"])), Decimal(str(settled["outstanding"])))
        tr.record_payment(rental.id, pay, "cash", "SIMULATED")
        paid = pay
        sim.event(f"Farmer pays Rs {pay} of the balance", "Recorded with the real balance-payment service", "payment", at=returned_at + timedelta(hours=1))
    rental.refresh_from_db()
    ledger = [{"type": e.entry_type, "label": e.get_entry_type_display(), "amount": e.amount, "note": e.note} for e in DepositLedger.objects.filter(rental=rental).order_by("id")]
    from finance import khata
    kh = khata.ledger(farmer)
    sim.before = {"deposit_held": settled["deposit_held"], "farmer_owes": 0, "refund": 0}
    sim.after = {"total_charges": settled["total_charges"], "deposit_applied": settled["deposit_applied"], "refund": settled["refund_due"],
                 "farmer_owes": rental.balance_due, "revenue_recognised": settled["revenue_recognised"], "damage_deducted": settled["damage_charge"]}
    sim.result = {
        "tool": {"code": tool.code, "name": tool.name, "replacement_value": tool.replacement_value},
        "policy": {"deposit_amount": pol.deposit_amount, "late_rate_multiplier": pol.late_rate_multiplier, "min_billable_days": pol.min_billable_days,
                   "grace_hours": pol.grace_hours, "daily_rate": rental.daily_rate},
        "timeline_facts": {"checkout_at": checkout_at, "expected_return_date": expected, "due_at": due, "returned_at": returned_at, "late_days": settled["late_days"]},
        "settlement": settled, "preview": preview, "ledger": ledger,
        "khata": {"balance": kh["balance"], "entries": [{"date": e["date"], "type": e["type"], "description": e["description"], "debit": e["debit"],
                                                         "credit": e["credit"], "balance": e["balance"]} for e in kh["entries"]]},
        "balance_paid": paid, "status": rental.status,
    }
    sim.say(f"The sprayer was due back at the end of {expected:%d %b} and came back {settled['late_days']} started day(s) late"
            + (" with damage" if p["damage_amount"] > 0 else "") + ".")
    sim.say(f"Rental Rs {settled['rental_charge']} ({settled['rental_days']} day(s) x Rs {rental.daily_rate}) + late Rs {settled['late_charge']} "
            f"({settled['late_days']} day(s)) + damage Rs {settled['damage_charge']} = Rs {settled['total_charges']}.")
    sim.say(f"Deposit held Rs {settled['deposit_held']}: Rs {settled['deposit_applied']} applied, Rs {settled['refund_due']} refunded"
            + (f", farmer still owes Rs {rental.balance_due}." if rental.balance_due > 0 else "."))
    sim.say(f"Only rental and late charges (Rs {settled['revenue_recognised']}) count as revenue; the deposit is a liability until applied.")


register(Spec(
    key="damaged_overdue_tool", order=4, icon="spray-can", title="Damaged and overdue tool",
    tagline="A battery sprayer comes back days late with a cracked tank.",
    summary=("Checkout, late return and damage run through the real tool-rental service. The settlement engine charges rental days and late days "
             "separately, deducts the authorised damage from the deposit and returns the rest, or leaves a balance for the farmer."),
    engines=["toolrental.services.checkout_tool / return_tool", "toolrental.settlement.compute_settlement", "toolrental.services.settle_rental",
             "finance.khata.ledger"],
    params=[SEED,
            P("days_late", "Days late", "int", 3, min=0, max=14),
            P("damage_amount", "Damage charge authorised (Rs)", "float", 400, min=0, max=20000),
            P("deposit_collected", "Deposit collected at checkout", "bool", True),
            P("balance_payment", "Farmer pays toward the balance (Rs)", "float", 0, min=0, max=20000)],
    run=run))
