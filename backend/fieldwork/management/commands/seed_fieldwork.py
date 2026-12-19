"""
python manage.py seed_fieldwork     (run AFTER seed_demo; safe to run twice)

Adds SYNTHETIC field records for the demo bookings: a JobExecution for every demo job that has an operator
(completed jobs -> hours/meter/area that reproduce the existing invoice quantity exactly; running jobs -> a running timer),
one finished-but-awaiting-review acre job, plus diesel fills per machine including two that the review rules flag.
All names, readings, litres and prices are invented for the demo. Hour-meter readings of the seeded bookings are
re-based onto each machine's own engine-hour counter so meters, executions and fuel logs agree with each other.
"""
import io
import random
from datetime import timedelta
from decimal import Decimal as D

from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone
from PIL import Image, ImageDraw

from bookings.models import Booking
from fieldwork import services
from fieldwork.models import FuelLog, JobDowntime, JobExecution, JobPhoto

LITRES_PER_HOUR = {"tractor": D("4.2"), "combine_harvester": D("11.5"), "straw_reaper": D("4.0")}
STUCK_REASONS = ["Tractor stuck in wet black soil", "Waited for farmer to clear the field edge", "Operator meal break",
                 "Chain slipped, refitted on site", "Waited for diesel from the depot"]
MARK = "DEMO-FW"


def demo_photo(seed, label):
    rng = random.Random(seed)
    img = Image.new("RGB", (480, 270), (96 + rng.randint(0, 30), 128 + rng.randint(0, 30), 72))
    d = ImageDraw.Draw(img)
    for i in range(0, 270, 18):  # furrow lines
        d.line([(0, i), (480, i + rng.randint(-6, 6))], fill=(70, 100, 52), width=3)
    d.rectangle([0, 238, 480, 270], fill=(23, 61, 45))
    d.text((12, 248), f"SYNTHETIC DEMO PHOTO - {label}", fill=(246, 245, 239))
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=70)
    return ContentFile(buf.getvalue(), name="demo.jpg")


def demo_signature(seed):
    rng = random.Random(seed)
    img = Image.new("RGB", (300, 120), "white")
    d = ImageDraw.Draw(img)
    pts, x = [], 20
    while x < 280:
        pts.append((x, 60 + rng.randint(-35, 35)))
        x += rng.randint(10, 22)
    d.line(pts, fill=(23, 61, 45), width=3)
    buf = io.BytesIO()
    img.save(buf, "PNG")
    return ContentFile(buf.getvalue(), name="sig.png")


class Command(BaseCommand):
    help = "Seed synthetic job executions and fuel logs for the demo bookings (idempotent)."

    @transaction.atomic
    def handle(self, *args, **opts):
        rng = random.Random(2026)
        jobs = (Booking.objects.filter(status__in=["completed", "in_progress"], reservations__operator__isnull=False,
                                       execution__isnull=True)
                .select_related("service", "farmer", "field").distinct())
        by_machine = {}
        for b in jobs:
            res = b.reservations.select_related("equipment", "operator")
            main = next((r.equipment for r in res if r.equipment_id), None)
            op = next((r.operator for r in res if r.operator_id), None)
            if main and op:
                by_machine.setdefault(main.id, (main, []))[1].append((b, op))
        created = fuel_created = 0
        for main, items in by_machine.values():
            items.sort(key=lambda t: t[0].actual_start or t[0].started_at or t[0].scheduled_start)
            done = [t for t in items if t[0].status == "completed"]
            running = [t for t in items if t[0].status == "in_progress"]
            hours = {b.id: (b.meter_end - b.meter_start) if (b.meter_start is not None and b.meter_end is not None) else D("0") for b, _ in done}
            total = sum(hours.values(), D("0"))
            now_counter = main.engine_hours if main.engine_hours is not None else D("0")
            counter = max(now_counter, total + D("10"))  # keep readings positive
            # Walk backwards from the machine's current counter: meter_end of the newest finished job = counter.
            ends = {}
            end = counter
            for b, _ in reversed(done):
                ends[b.id] = end
                end -= hours[b.id]
            prev_fill = None
            for b, op in done:
                created += self._completed(b, op, main, ends[b.id] - hours[b.id], ends[b.id], rng)
            for b, op in running:
                created += self._running(b, op, main, counter)
        from equipment.models import Equipment

        for main in Equipment.objects.filter(executions__isnull=False).distinct().order_by("code"):
            rows = main.executions.filter(booking__status="completed").select_related("booking", "operator").order_by("start_at")
            done = [(e.booking, e.operator) for e in rows]
            fuel_created += self._fuel(main, done, rng)
            self._history(main, done, rng)
        self._flagged_cases()
        self.stdout.write(self.style.SUCCESS(
            f"seed_fieldwork: {created} executions, fuel logs now {FuelLog.objects.count()} (synthetic demo data)."))

    # ---------------------------------------------------------------- executions
    def _completed(self, b, op, main, m_start, m_end, rng):
        unit = b.service.billing_unit
        start, end = b.actual_start, b.actual_end
        Booking.objects.filter(pk=b.pk).update(meter_start=m_start, meter_end=m_end if m_end > m_start else m_start)
        ex = JobExecution.objects.create(
            booking=b, operator=op, equipment=main, status=JobExecution.Status.COMPLETED, start_at=start, end_at=end,
            meter_start=m_start, meter_end=m_end, actual_acres=b.actual_quantity if unit == "acre" else None,
            farmer_confirmed=True, confirmed_by_name=b.farmer.name, confirmed_at=end + timedelta(minutes=3),
            notes=b.completion_notes,
        )
        elapsed = D((end - start).total_seconds()) / 3600
        if unit == "hour":
            gap_minutes = int(round((elapsed - b.actual_quantity) * 60))
            if gap_minutes > 0:  # billed less than the clock time: the rest was non-billable downtime
                JobDowntime.objects.create(execution=ex, minutes=gap_minutes, reason=STUCK_REASONS[b.id % len(STUCK_REASONS)])
                ex.downtime_reason = STUCK_REASONS[b.id % len(STUCK_REASONS)]
        elif unit == "acre" and b.id % 3 == 0:
            JobDowntime.objects.create(execution=ex, minutes=35, reason=STUCK_REASONS[0])
            ex.downtime_reason = STUCK_REASONS[0]
        services.recompute(ex)
        services.compare_area(ex)
        if unit == "hour" and b.actual_quantity > ex.billable_hours:
            # Billed for more than the clock time: a manager authorised the overrun (recorded as such).
            ex.approved_hours = b.actual_quantity
            ex.status = JobExecution.Status.VERIFIED
            ex.verified_at, ex.verification_note = end + timedelta(hours=2), "Synthetic demo: manager authorised extra setup time"
        ex.save()
        assert services.authorised_quantity(ex) == b.actual_quantity or unit == "day", (b.reference, services.authorised_quantity(ex))
        JobPhoto.objects.create(execution=ex, image=demo_photo(b.id, "finished field"), kind="field_end", taken_at=end)
        ex.signature_data.save(f"sig-{b.id}.png", demo_signature(b.id), save=True)
        return 1

    def _running(self, b, op, main, counter):
        Booking.objects.filter(pk=b.pk).update(meter_start=counter)
        start = b.started_at or timezone.now()
        ex = JobExecution.objects.create(booking=b, operator=op, equipment=main, status=JobExecution.Status.RUNNING,
                                         start_at=start, meter_start=counter)
        if b.service.billing_unit == "acre" and b.quantity >= 6:
            # One finished acre job whose recorded area is far below the booked area: waits for a manager (never billed automatically).
            ex.end_at, ex.meter_end, ex.actual_acres = start + timedelta(hours=3), counter + D("3.0"), (b.quantity * D("0.4")).quantize(D("0.01"))
            ex.farmer_confirmed, ex.confirmed_by_name, ex.confirmed_at = True, b.farmer.name, ex.end_at
            ex.status = JobExecution.Status.DISPUTED
            services.recompute(ex)
            services.compare_area(ex)
            ex.needs_review = True
            ex.notes = "Synthetic demo: wet patch could not be worked"
        ex.save()
        JobPhoto.objects.create(execution=ex, image=demo_photo(b.id + 500, "field before work"), kind="field_start", taken_at=start)
        return 1

    # ---------------------------------------------------------------- fuel
    def _fuel(self, main, done, rng):
        if not done or main.category not in LITRES_PER_HOUR:
            return 0
        n = 0
        base = LITRES_PER_HOUR[main.category]
        for i, (b, op) in enumerate(done):
            ref = f"{MARK}-{b.reference}"
            existing = FuelLog.objects.filter(receipt_reference=ref).first()
            if existing:
                if b.meter_end is not None and existing.meter_reading != b.meter_end:  # keep fuel meters in step with the job meters
                    FuelLog.objects.filter(pk=existing.pk).update(meter_reading=b.meter_end)
                continue
            h = b.meter_end - b.meter_start
            if h <= 0:
                continue
            litres = (base * h * D(str(round(rng.uniform(0.94, 1.08), 3)))).quantize(D("0.5"))
            price = D("89.50") + D(str(rng.choice([0, 0.4, 0.8, 1.2])))
            FuelLog.objects.create(
                equipment=main, booking=b, operator=op, filled_at=b.actual_end + timedelta(minutes=20), litres=max(litres, D("1")),
                cost_per_litre=price, total_cost=services.q2(max(litres, D("1")) * price), meter_reading=b.meter_end,
                receipt_reference=ref, notes="Synthetic demo fill after the job",
            )
            n += 1
        return n

    def _history(self, main, done, rng):
        """Earlier fills (not tied to a booking) so each machine has a meter-linked history to measure consumption against."""
        if not done or main.category not in LITRES_PER_HOUR:
            return
        first = done[0][0]
        base = LITRES_PER_HOUR[main.category]
        op = done[0][1]
        readings = []
        r = first.meter_start
        gaps = [D(str(rng.choice([3, 4, 5]))) for _ in range(2)]  # two short earlier fills: enough to measure consumption, small next to real revenue
        for g in gaps:  # walk backwards from the first job's start reading
            readings.append(r)
            r -= g
        readings.append(r)
        readings.reverse()  # ascending: 2 gaps -> 3 readings, last one == first job's meter_start
        spike_k = 1 if main.code == "TR-02" else None  # one deliberately high fill (flagged by the consumption rule)
        when = first.actual_start - timedelta(days=2)
        for k in range(len(readings) - 1, -1, -1):
            ref = f"{MARK}-HIST-{main.code}-{k}"
            if not FuelLog.objects.filter(receipt_reference=ref).exists() and readings[k] > 0:
                hours = readings[k] - readings[k - 1] if k > 0 else D("4")
                factor = D(str(round(rng.uniform(0.95, 1.07), 3)))
                if k == spike_k:
                    factor = D("2.4")
                litres = max((base * hours * factor).quantize(D("0.5")), D("1"))
                price = D("88.90") + D(str(rng.choice([0, 0.3, 0.6])))
                FuelLog.objects.create(equipment=main, operator=op, filled_at=when - timedelta(days=(len(readings) - 1 - k) * 3),
                                       litres=litres, cost_per_litre=price, total_cost=services.q2(litres * price),
                                       meter_reading=readings[k], receipt_reference=ref, notes="Synthetic demo: earlier fill")

    def _flagged_cases(self):
        """The PDF's 'tank filled twice': a second fill hours after a job fill with no engine hours in between."""
        from equipment.models import Equipment

        twice_m = Equipment.objects.filter(code__endswith="03", category="tractor").first()
        if not twice_m:
            return
        ref = f"{MARK}-TWICE-{twice_m.code}"
        last = FuelLog.objects.filter(equipment=twice_m, booking__isnull=False).order_by("-filled_at").first()
        if last and not FuelLog.objects.filter(receipt_reference=ref).exists():
            FuelLog.objects.create(equipment=twice_m, operator=last.operator, filled_at=last.filled_at + timedelta(hours=5), litres=D("38.0"),
                                   cost_per_litre=D("90.00"), total_cost=D("3420.00"), meter_reading=last.meter_reading,
                                   receipt_reference=ref, notes="Synthetic demo: tank filled again the same day, no engine hours in between")
