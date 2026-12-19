"""
Scenario 6 - Harvest payment collection.

REAL code used: bookings.services.start_booking / complete_booking (+ finance.services.create_invoice_for_booking), finance.services.set_payment_terms,
finance.services.record_farmer_payment (oldest invoice first, overpayment refused), finance.khata.ledger / farmer_summary / village_dues.
Machine contribution is a SIMPLE documented allocation computed here (no cost data is included, so it is NOT profit).
"""
from collections import defaultdict
from datetime import timedelta
from decimal import Decimal

from bookings.services import complete_booking, start_booking
from finance import khata, services as fin
from finance.models import Invoice, Payment
from scheduling.models import Reservation

from . import world
from .registry import SEED, P, Spec, register

D = Decimal
MIX = [("seed-drilling", [8, 10, 12, 14]), ("combine-harvesting", [6, 8, 10]), ("tractor-rotavator", [3, 4, 5, 6])]


def run(sim):
    p = sim.params
    rng = sim.rng
    world.clear_calendar(sim)
    svcs = {code: world.service(code) for code, _ in MIX}
    all_v = world.villages(sim)
    vill = rng.sample(all_v, min(p["villages"], len(all_v)))
    dues_start = {r["village_id"]: r for r in khata.village_dues()}
    farmers, jobs = [], []
    job_no = 0
    for i in range(p["farmers"]):
        v = vill[i % len(vill)]
        f = world.farmer(sim, i + 1, v, acres=10)
        farmers.append(f)
        for _ in range(rng.choice([1, 2])):
            code, qtys = MIX[rng.randrange(len(MIX))]
            svc, qty = svcs[code], rng.choice(qtys)
            job_no += 1
            day = world.at(sim.now.date() - timedelta(days=2 + job_no), 6)
            b = world.booking(sim, f, svc, qty, day.date(), hours_ago=24 * (3 + job_no), field_obj=world.field(sim, f, v, qty))
            machines, op = world.crew_for(svc)
            dur = timedelta(hours=float(b.estimated_duration_hours))
            world.place_job(b, machines, op, day, day + dur)
            start_booking(b)
            complete_booking(b, actual_quantity=qty, actual_start=day, actual_end=day + dur, completion_notes="SIMULATED completed job")
            jobs.append(b.id)
    invoices = list(Invoice.objects.filter(booking_id__in=jobs).select_related("farmer__village", "booking__service"))
    billed = sum((i.total_amount for i in invoices), D("0"))
    sim.event(f"{len(jobs)} jobs completed and invoiced", f"{len(farmers)} farmers in {len(vill)} villages, Rs {billed} billed through the real completion path", "billing")
    dues_billed = _diff(khata.village_dues(), dues_start)
    deferred = 0
    if p["deferred_share_pct"]:
        for f in farmers:
            if rng.random() * 100 < p["deferred_share_pct"]:
                for inv in Invoice.objects.filter(farmer=f):
                    fin.set_payment_terms(inv, deferred_until_harvest=True)
                deferred += 1
    sim.event("Harvest ends; farmers start paying", f"{deferred} farmer(s) had promised to pay after harvest", "harvest")

    pays = []
    for i, f in enumerate(farmers):
        owed = sum((x.outstanding for x in Invoice.objects.filter(farmer=f)), D("0"))
        pct = max(0, min(100, p["pay_percent"] + rng.choice([-20, -10, 0, 0, 10, 20])))
        if p["some_pay_nothing"] and i % 4 == 3:
            pct = 0
        amount = (owed * D(pct) / 100).quantize(D("1"))
        if amount > 0:
            method = rng.choice(["cash", "upi"])
            made, _ = fin.record_farmer_payment(f, amount=amount, method=method, reference=f"SIM-UTR-{i + 1:04d}" if method == "upi" else "",
                                                idempotency_key=f"sim-{sim.seed}-{i}", recorded_by=sim.manager)
            pays.append({"farmer": f.name.replace(world.PREFIX, ""), "village": f.village.name, "amount": amount, "method": method, "pct": pct, "invoices": len(made)})
            if len(pays) <= 4:
                sim.event(f"{f.name.replace(world.PREFIX, '')} pays Rs {amount}", f"{pct}% of Rs {owed} due, {method}", "payment")
        else:
            pays.append({"farmer": f.name.replace(world.PREFIX, ""), "village": f.village.name, "amount": D("0"), "method": None, "pct": 0, "invoices": 0})
    collected = sum((x["amount"] for x in pays), D("0"))
    sim.event(f"Rs {collected} collected from {sum(1 for x in pays if x['amount'] > 0)} of {len(farmers)} farmers", "Payments applied oldest invoice first by the real payment service", "collected")

    rows = []
    for f in farmers:
        s = khata.farmer_summary(f)
        led = khata.ledger(f)
        fi = list(Invoice.objects.filter(farmer=f))
        tot, paid = sum((x.total_amount for x in fi), D("0")), sum((x.amount_paid for x in fi), D("0"))
        rows.append({"farmer": f.name.replace(world.PREFIX, ""), "village": f.village.name, "invoices": len(fi), "billed": tot, "paid": paid,
                     "outstanding": tot - paid, "status": "paid" if tot == paid else ("partial" if paid > 0 else "unpaid"),
                     "deferred_until_harvest": s["deferred_until_harvest"], "expected_payment_date": s["expected_payment_date"],
                     "ledger": [{"date": e["date"], "type": e["type"], "ref": e["ref"], "description": e["description"], "debit": e["debit"],
                                 "credit": e["credit"], "balance": e["balance"]} for e in led["entries"]]})
    dues_after = _diff(khata.village_dues(), dues_start)
    # machine contribution: invoice split equally among the machines reserved on the job
    contrib = defaultdict(lambda: {"jobs": 0, "hours": 0.0, "billed": D("0"), "collected": D("0")})
    res = defaultdict(list)
    for r in Reservation.objects.filter(booking_id__in=jobs, equipment__isnull=False).select_related("equipment"):
        res[r.booking_id].append(r)
    for inv in invoices:
        inv.refresh_from_db()
        rs = res.get(inv.booking_id, [])
        for r in rs:
            c = contrib[r.equipment.code]
            c["jobs"] += 1
            c["hours"] += (r.end - r.start).total_seconds() / 3600
            c["billed"] += inv.total_amount / len(rs)
            c["collected"] += inv.amount_paid / len(rs)
    machines = [{"machine": k, "jobs": v["jobs"], "hours": round(v["hours"], 1), "billed": v["billed"].quantize(D("0.01")), "collected": v["collected"].quantize(D("0.01")),
                 "collected_per_hour": (v["collected"] / D(str(v["hours"]))).quantize(D("0.01")) if v["hours"] else None} for k, v in sorted(contrib.items())]
    outstanding = billed - collected
    counts = {s: sum(1 for r in rows if r["status"] == s) for s in ("paid", "partial", "unpaid")}
    sim.before = {"billed": billed, "collected": 0, "outstanding": billed, "farmers_paid_in_full": 0}
    sim.after = {"billed": billed, "collected": collected, "outstanding": outstanding,
                 "collection_rate_pct": round(float(collected / billed * 100), 1) if billed else 0, "farmers_paid_in_full": counts["paid"],
                 "farmers_partial": counts["partial"], "farmers_unpaid": counts["unpaid"], "villages_with_dues": sum(1 for r in dues_after if r["outstanding"] > 0)}
    sim.result = {
        "farmers": rows, "payments": pays, "village_dues_before_payments": dues_billed, "village_dues_after_payments": dues_after,
        "machine_contribution": {"rows": machines, "method": "Each invoice is split equally among the machines reserved on its job; 'collected' uses the amount actually paid. "
                                                              "No fuel, wage or repair cost is included, so this is revenue contribution, not profit."},
        "totals": {"jobs": len(jobs), "billed": billed, "collected": collected, "outstanding": outstanding, "methods": {m: sum((x["amount"] for x in pays if x["method"] == m), D("0")) for m in ("cash", "upi")}},
        "inputs": {"farmers": p["farmers"], "villages": [v.name for v in vill], "pay_percent": p["pay_percent"], "seed": sim.seed},
        "note": "UPI is only recorded (a reference is typed in); nothing is processed or verified with a bank.",
    }
    sim.say(f"{len(jobs)} completed jobs for {len(farmers)} farmers were billed Rs {billed}; after harvest the farmers paid Rs {collected} ({sim.after['collection_rate_pct']}%), leaving Rs {outstanding} outstanding.")
    sim.say(f"{counts['paid']} farmer(s) paid in full, {counts['partial']} paid part, {counts['unpaid']} paid nothing yet.")
    top = sorted(dues_after, key=lambda r: -r["outstanding"])[:1]
    if top and top[0]["outstanding"] > 0:
        sim.say(f"The village with the largest remaining dues is {top[0]['village']} (Rs {top[0]['outstanding']} across {top[0]['farmers']} farmer(s)).")
    if machines:
        best = max(machines, key=lambda m: m["collected"])
        sim.say(f"Highest collected revenue per machine in this run: {best['machine']} (Rs {best['collected']} over {best['hours']} h; revenue split, not profit).")


def _diff(now_rows, start_by_village):
    out = []
    for r in now_rows:
        s = start_by_village.get(r["village_id"], {})
        o = r["outstanding"] - (s.get("outstanding") or D("0"))
        if o != 0 or (r["invoices"] - (s.get("invoices") or 0)):
            out.append({"village_id": r["village_id"], "village": r["village"], "outstanding": o, "farmers": r["farmers"] - (s.get("farmers") or 0),
                        "invoices": r["invoices"] - (s.get("invoices") or 0)})
    return sorted(out, key=lambda r: -r["outstanding"])


register(Spec(
    key="harvest_payments", order=6, icon="wallet", title="Harvest payment collection",
    tagline="Farmers pay part of what they owe once the crop is sold.",
    summary=("Completed jobs are billed through the real completion path; farmers then pay partly after harvest through the real payment service "
             "(oldest invoice first). The ledger, remaining dues, village-wise dues and a simple machine revenue contribution are read back from the real records."),
    engines=["bookings.services.complete_booking", "finance.services.record_farmer_payment / set_payment_terms", "finance.khata.ledger / village_dues"],
    params=[SEED,
            P("farmers", "Farmers", "int", 8, min=2, max=20),
            P("villages", "Villages", "int", 4, min=1, max=8),
            P("pay_percent", "Typical share paid (%)", "int", 50, min=0, max=100, help="Each farmer pays this +/-20 points (seeded)."),
            P("deferred_share_pct", "Promised 'after harvest' (%)", "int", 50, min=0, max=100),
            P("some_pay_nothing", "Every 4th farmer pays nothing yet", "bool", True)],
    run=run))
