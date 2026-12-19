"""
Scenario 5 - Field-work dispute (area and stuck time).

REAL code used: crm.services.resolve_acres_per_unit (district bigha factor), geo.geometry (mapped area from a boundary),
fieldwork.services start_job / add_downtime / complete_work / confirm_farmer / verify_execution (area comparison, downtime rules,
billable hours), bookings.services.complete_booking and finance.services.create_invoice_for_booking (the invoice).
"""
import math
from datetime import timedelta
from decimal import Decimal

from crm.models import DistrictLandUnit, FarmField
from crm.services import resolve_acres_per_unit, to_acres
from farmers.models import LandUnit
from fieldwork import services as fw
from finance.models import Invoice
from geo import geometry

from . import world
from .registry import SEED, P, Spec, register

D = Decimal


def _rect(lat, lon, area_m2):
    w = math.sqrt(area_m2 * 1.6)
    h = area_m2 / w
    dlat, dlon = h / 2 / 111320.0, w / 2 / (111320.0 * math.cos(math.radians(lat)))
    ring = [[lon - dlon, lat - dlat], [lon + dlon, lat - dlat], [lon + dlon, lat + dlat], [lon - dlon, lat + dlat], [lon - dlon, lat - dlat]]
    return {"type": "Polygon", "coordinates": [ring]}


def _exec_view(ex):
    return {"status": ex.status, "needs_review": ex.needs_review, "review_reason": ex.review_reason, "actual_acres": ex.actual_acres,
            "reference_acres": ex.reference_acres, "area_difference_pct": ex.area_difference_pct, "engine_hours": ex.engine_hours,
            "downtime_hours": ex.downtime_hours, "productive_hours": ex.productive_hours, "billable_hours": ex.billable_hours,
            "approved_hours": ex.approved_hours, "approved_acres": ex.approved_acres, "farmer_confirmed": ex.farmer_confirmed,
            "confirmed_by_name": ex.confirmed_by_name, "start_at": ex.start_at, "end_at": ex.end_at, "meter_start": ex.meter_start, "meter_end": ex.meter_end,
            "downtimes": [{"id": d.id, "minutes": d.minutes, "reason": d.reason, "billable": d.billable} for d in ex.downtimes.all()]}


def run(sim):
    p = sim.params
    world.clear_calendar(sim)
    seed_svc, rot_svc = world.service("seed-drilling"), world.service("tractor-rotavator")
    village = world.villages(sim)[0]
    bigha, created = LandUnit.objects.get_or_create(code="bigha", defaults=dict(name="Bigha", acres_per_unit=D("0.25")))
    if created:
        sim.assume("No 'bigha' land unit exists in this system, so one (0.25 acre) is created for the simulation only.")
    if p["district_bigha_acres"]:
        DistrictLandUnit.objects.update_or_create(district=village.district, unit=bigha, defaults={"acres_per_unit": D(str(p["district_bigha_acres"]))})
        sim.assume(f"District factor typed for this run: 1 bigha = {p['district_bigha_acres']} acre in {village.district}.")
    factor, source = resolve_acres_per_unit(bigha, village)
    declared = to_acres(p["bigha"], factor)
    farmer = world.farmer(sim, 1, village, "Disputing farmer", acres=float(declared))
    ring = _rect(float(village.latitude), float(village.longitude), p["mapped_acres"] * geometry.M2_PER_ACRE)
    poly = geometry.validate_polygon(ring)
    mapped = D(str(round(geometry.m2_to_acres(geometry.polygon_area_m2(poly["coordinates"][0])), 2)))
    fld = FarmField.objects.create(farmer=farmer, name="[SIM] disputed field", village=village, crop="soybean", original_area=D(str(p["bigha"])),
                                   original_unit=bigha, conversion_factor_used=factor, declared_acres=declared, geometry=poly, mapped_acres=mapped,
                                   latitude=village.latitude, longitude=village.longitude)
    sim.event(f"Farmer declares {p['bigha']} bigha", f"At the {source} factor of {factor} acre per bigha = {declared} acres declared", "declare", at=sim.now - timedelta(days=2))
    sim.event(f"Field boundary mapped: {mapped} acres", "Map-derived estimate from the drawn boundary, not a survey", "map", at=sim.now - timedelta(days=1))

    # ------------------------------------------------ job A: acre-billed seed drilling (area dispute)
    machines, op = world.crew_for(seed_svc)
    bA = world.booking(sim, farmer, seed_svc, declared, sim.now.date(), hours_ago=48, field_obj=fld)
    startA = sim.now - timedelta(hours=9)
    recorded = D(str(p["recorded_acres"]))
    elapsedA = timedelta(hours=float(recorded / seed_svc.acres_per_hour))
    world.place_job(bA, machines, op, startA, startA + elapsedA)
    exA = fw.start_job(bA, op, meter_start=D("1200.0"), at=startA)
    sim.event("Seed drilling starts", f"Booked for the declared {declared} acres", "start", at=startA)
    exA = fw.complete_work(exA, meter_end=D("1200.0") + D(str(round(elapsedA.total_seconds() / 3600, 1))), actual_acres=recorded, notes="SIMULATED job", at=startA + elapsedA)
    sim.event(f"Operator records {recorded} acres", exA.review_reason or "Within the allowed difference", "record", at=startA + elapsedA)
    exA = fw.confirm_farmer(exA, name=farmer.name.replace(world.PREFIX, ""), at=startA + elapsedA + timedelta(minutes=5))
    invA_before = Invoice.objects.filter(booking=bA).exists()
    sim.event("Farmer confirms on the phone", "Not billed yet: a manager must confirm the area" if not invA_before and exA.needs_review else "Billed", "confirm",
              at=startA + elapsedA + timedelta(minutes=5))
    basis = {"mapped": mapped, "recorded": recorded, "declared": declared}[p["approve_basis"]]
    exA_snapshot_before = _exec_view(exA)
    exA = fw.verify_execution(exA, sim.manager, approved_acres=basis, note=f"SIMULATED: manager accepts the {p['approve_basis']} area")
    sim.event(f"Manager verifies {basis} acres ({p['approve_basis']} basis)", "Invoice follows the verified quantity", "verify")
    invA = Invoice.objects.get(booking=bA)
    excluded_A = []
    if recorded > basis:
        extra = recorded - basis
        excluded_A.append({"item": f"{extra} acres recorded above the verified area", "quantity": extra, "amount": extra * bA.agreed_rate,
                           "reason": f"Not billed: the manager verified the {p['approve_basis']} area ({basis} acres) after the recorded area differed from the field's mapped area."})

    # ------------------------------------------------ job B: hour-billed rotavator (stuck in black soil)
    machinesB, opB = world.crew_for(rot_svc)
    hours_booked = D("4")
    bB = world.booking(sim, farmer, rot_svc, hours_booked, sim.now.date(), hours_ago=47, field_obj=fld)
    startB = sim.now - timedelta(hours=3.5)
    world.place_job(bB, machinesB, opB, startB, startB + timedelta(hours=4))
    exB = fw.start_job(bB, opB, meter_start=D("3100.0"), at=startB)
    sim.event("Rotavator job starts", "", "start", at=startB)
    if p["stuck_minutes"]:
        exB = fw.add_downtime(exB, minutes=p["stuck_minutes"], reason="Tractor stuck in black soil")
        sim.event(f"Tractor stuck in black soil for {p['stuck_minutes']} min", "Recorded as downtime: non-billable unless a manager authorises it", "downtime", at=startB + timedelta(hours=1))
    exB = fw.complete_work(exB, meter_end=D("3104.0"), notes="SIMULATED job", at=startB + timedelta(hours=4))
    exB = fw.confirm_farmer(exB, name=farmer.name.replace(world.PREFIX, ""), at=startB + timedelta(hours=4, minutes=5))
    sim.event("Operator finishes, farmer confirms", f"Billable hours {exB.billable_hours} of {exB.engine_hours} on the meter", "confirm", at=startB + timedelta(hours=4, minutes=5))
    if p["bill_stuck_time"] and exB.downtimes.exists():
        exB = fw.verify_execution(exB, sim.manager, downtime=[{"id": d.id, "billable": True} for d in exB.downtimes.all()], note="SIMULATED: manager bills the stuck time")
        sim.event("Manager authorises the stuck time as billable", "Invoice re-based by the real verification path", "verify")
    invB = Invoice.objects.get(booking=bB)
    exB.refresh_from_db()
    excl_h = D(str(exB.downtime_hours)) if not p["bill_stuck_time"] else D("0")
    excluded_B = [{"item": f"{excl_h} h stuck / downtime", "quantity": excl_h, "amount": excl_h * bB.agreed_rate,
                   "reason": "Non-billable: downtime is excluded from billable hours unless a manager authorises it."}] if excl_h > 0 else []

    def inv_view(inv, b, ex):
        inv.refresh_from_db()
        return {"invoice": inv.reference, "booking": b.reference, "service": b.service.name, "unit": b.service.billing_unit, "rate": b.agreed_rate,
                "quantity": b.actual_quantity, "base_amount": inv.base_amount, "tax_amount": inv.tax_amount, "total": inv.total_amount,
                "tax_note": inv.tax_note, "execution": _exec_view(ex)}

    invoices = [inv_view(invA, bA, exA), inv_view(invB, bB, exB)]
    total = sum((i["total"] for i in invoices), D("0"))
    on_declared = declared * bA.agreed_rate
    on_recorded = recorded * bA.agreed_rate
    sim.before = {"declared_acres": declared, "mapped_acres": mapped, "recorded_acres": recorded, "area_gap_pct": exA_snapshot_before["area_difference_pct"],
                  "seed_drilling_if_billed_on_declared": on_declared, "seed_drilling_if_billed_on_recorded": on_recorded,
                  "rotavator_if_billed_on_elapsed_hours": float(exB.engine_hours) * float(bB.agreed_rate)}
    sim.after = {"verified_acres": basis, "seed_drilling_invoice": invA.total_amount, "rotavator_billable_hours": exB.approved_hours if exB.approved_hours is not None else exB.billable_hours,
                 "rotavator_invoice": invB.total_amount, "total_invoiced": total}
    sim.result = {
        "land": {"declared_bigha": p["bigha"], "factor_acres_per_bigha": factor, "factor_source": source, "declared_acres": declared, "mapped_acres": mapped,
                 "recorded_acres": recorded, "difference_vs_mapped_pct": exA_snapshot_before["area_difference_pct"], "allowed_difference_pct": fw.rule("acre_dispute_pct"),
                 "approve_basis": p["approve_basis"], "verified_acres": basis, "boundary": poly},
        "jobs": {"area_dispute": {"before_verification": exA_snapshot_before, "after_verification": _exec_view(exA), "invoice_existed_before_verification": invA_before},
                 "stuck_time": {"execution": _exec_view(exB)}},
        "invoices": invoices, "excluded": excluded_A + excluded_B, "total_invoiced": total,
    }
    sim.say(f"The farmer declared {p['bigha']} bigha = {declared} acres ({source} factor {factor}); the mapped boundary measures {mapped} acres; the operator recorded {recorded} acres.")
    sim.say(f"Recorded vs mapped differs by {exA_snapshot_before['area_difference_pct']}% (allowed: {fw.rule('acre_dispute_pct')}%), so "
            + ("the job was held for manager review and NOT billed." if exA_snapshot_before["needs_review"] else "no review was needed."))
    sim.say(f"The manager verified {basis} acres ({p['approve_basis']} basis): seed-drilling invoice Rs {invA.total_amount} at Rs {bA.agreed_rate} per acre.")
    if excl_h > 0:
        sim.say(f"{p['stuck_minutes']} min stuck in black soil was recorded as downtime: billable hours {exB.billable_hours} of {exB.engine_hours} on the meter; {excl_h} h excluded (Rs {excl_h * bB.agreed_rate}).")
    elif p["stuck_minutes"]:
        sim.say("The manager authorised the stuck time, so it is billed.")
    sim.say(f"Total invoiced for the two jobs: Rs {total}.")


register(Spec(
    key="field_work_dispute", order=5, icon="ruler", title="Field work dispute",
    tagline="12 bigha declared, a different area mapped and recorded, and an hour stuck in black soil.",
    summary=("The farmer's declared bigha, the mapped boundary and the operator's recorded acres disagree; the real field-work rules hold the job for "
             "review, the manager verifies, and the real invoice path bills only what was verified. A second job shows non-billable stuck time."),
    engines=["crm.services.resolve_acres_per_unit (district factor)", "geo.geometry (mapped area)", "fieldwork.services.complete_work / confirm_farmer / verify_execution",
             "bookings.services.complete_booking", "finance.services.create_invoice_for_booking"],
    params=[SEED,
            P("bigha", "Declared area (bigha)", "float", 12, min=1, max=200),
            P("district_bigha_acres", "Acres per bigha in this district", "float", None, min=0.05, max=5, help="Blank = the system's configured factor."),
            P("mapped_acres", "Mapped boundary area (acres)", "float", 7.0, min=0.5, max=200),
            P("recorded_acres", "Operator recorded area (acres)", "float", 9.5, min=0.5, max=200),
            P("approve_basis", "Manager approves the", "choice", "mapped", choices=[{"value": "mapped", "label": "mapped area"}, {"value": "recorded", "label": "recorded area"}, {"value": "declared", "label": "declared area"}]),
            P("stuck_minutes", "Time stuck (minutes)", "int", 60, min=0, max=240),
            P("bill_stuck_time", "Manager bills the stuck time", "bool", False)],
    run=run))
