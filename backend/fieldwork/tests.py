import io
import sys
import uuid
from datetime import timedelta
from decimal import Decimal as D
from types import SimpleNamespace
from unittest import mock

from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from django.utils import timezone
from PIL import Image
from rest_framework.test import APIClient

from accounts.models import User
from bookings.models import Booking
from config.testing import book, make_farmer, make_fleet, make_services, make_users, tomorrow
from crm.models import FarmField
from equipment.models import Equipment, Operator
from farmers.models import LandUnit, Village
from finance.models import Invoice
from scheduling import scheduler

from . import services
from .models import FuelLog, JobDowntime, JobExecution, SyncOperation

API = "/api/v1"


def png_bytes(size=(40, 20), fmt="PNG"):
    buf = io.BytesIO()
    Image.new("RGB", size, "white").save(buf, fmt)
    return buf.getvalue()


class FieldBase(TestCase):
    def setUp(self):
        self.manager, self.op_user = make_users()
        self.farmer, self.svc, self.fleet = make_farmer(), make_services(), make_fleet()
        self.operator = self.fleet["operator"]
        self.operator.user = self.op_user
        self.operator.save()
        self.mgr, self.op = APIClient(), APIClient()
        self.mgr.force_authenticate(self.manager)
        self.op.force_authenticate(self.op_user)

    def scheduled(self, key="rotavator", qty=4, **kw):
        booking = book(self.farmer, self.svc[key], qty, **kw)
        result = scheduler.allocate_booking(booking)
        self.assertTrue(result.scheduled, result.message)
        return Booking.objects.get(pk=booking.pk)

    def post(self, booking, action, data=None, client=None, fmt="json"):
        return (client or self.op).post(f"{API}/fieldwork/jobs/{booking.id}/{action}/", data or {}, format=fmt)

    def run_job(self, booking, hours=4, pause_minutes=0, acres=None, meter_start="100.0", meter_end=None, confirm=True):
        """Operator flow with explicit device timestamps (as the offline queue sends them)."""
        t0 = timezone.now() - timedelta(hours=hours + 1)
        self.assertEqual(self.post(booking, "start", {"meter_start": meter_start, "at": t0.isoformat()}).status_code, 200)
        if pause_minutes:
            self.post(booking, "pause", {"reason": "Stuck in wet black soil", "at": (t0 + timedelta(hours=1)).isoformat()})
            self.post(booking, "resume", {"at": (t0 + timedelta(hours=1, minutes=pause_minutes)).isoformat()})
        meter_end = meter_end or str(D(meter_start) + D(hours) - D(pause_minutes) / 60)
        body = {"meter_end": meter_end, "at": (t0 + timedelta(hours=hours)).isoformat()}
        if acres:
            body["actual_acres"] = acres
        done = self.post(booking, "complete", body)
        if confirm and done.status_code == 200:
            self.post(booking, "confirm", {"name": "Test Farmer"})
        return done


class IsolationTests(FieldBase):
    def setUp(self):
        super().setUp()
        self.other_user = User.objects.create_user("op2", password="pw12345!", role="operator")
        self.other = Operator.objects.create(name="Other Operator", skills=["tractor"], user=self.other_user, is_active=False)
        self.op2 = APIClient()
        self.op2.force_authenticate(self.other_user)

    def test_operator_cannot_see_or_touch_another_operators_job(self):
        booking = self.scheduled()
        url = f"{API}/fieldwork/jobs/{booking.id}/"
        self.assertEqual(self.op.get(url).status_code, 200)
        self.assertEqual(self.op2.get(url).status_code, 404)
        self.assertEqual(self.op2.post(url + "start/", {"meter_start": "10"}, format="json").status_code, 404)
        self.assertEqual(self.op2.post(url + "complete/", {"meter_end": "20"}, format="json").status_code, 404)
        self.assertEqual(self.op2.get(f"{API}/fieldwork/jobs/").json()["results"], [])
        self.assertEqual(len(self.op.get(f"{API}/fieldwork/jobs/").json()["results"]), 1)
        self.assertFalse(JobExecution.objects.exists())

    def test_sync_rejects_foreign_job_without_applying(self):
        booking = self.scheduled()
        op_id = str(uuid.uuid4())
        res = self.op2.post(f"{API}/fieldwork/sync/", {"operations": [
            {"op_id": op_id, "type": "start", "booking_id": booking.id, "payload": {"meter_start": "5"}}]}, format="json")
        self.assertEqual(res.json()["results"][0]["status"], "rejected")
        self.assertEqual(res.json()["results"][0]["code"], "not_assigned")
        self.assertFalse(JobExecution.objects.exists())

    def test_managers_and_anonymous_are_not_field_operators_and_no_money_leaks(self):
        booking = self.scheduled()
        self.assertEqual(self.mgr.get(f"{API}/fieldwork/jobs/").status_code, 403)
        self.assertEqual(APIClient().get(f"{API}/fieldwork/jobs/").status_code, 401)
        self.assertEqual(self.op.get(f"{API}/fuel-logs/").status_code, 403)
        self.assertEqual(self.op.get(f"{API}/fieldwork/executions/").status_code, 403)
        text = self.op.get(f"{API}/fieldwork/jobs/{booking.id}/").content.decode().lower()
        for word in ("rate", "amount", "price", "invoice", "cost", "total"):
            self.assertNotIn(word, text)


class JobMathTests(FieldBase):
    def test_meter_validation(self):
        booking = self.scheduled()
        self.assertEqual(self.post(booking, "start", {}).status_code, 400)  # meter required
        self.assertEqual(self.post(booking, "start", {"meter_start": "-1"}).status_code, 400)
        self.assertEqual(self.post(booking, "start", {"meter_start": "100"}).status_code, 200)
        res = self.post(booking, "complete", {"meter_end": "90"})
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.json()["error"]["code"], "meter_backwards")
        self.assertEqual(self.post(booking, "complete", {"meter_end": "110", "at": (timezone.now() - timedelta(hours=1)).isoformat()}).status_code, 200)

    def test_cannot_complete_a_job_that_was_never_started(self):
        booking = self.scheduled()
        res = self.post(booking, "complete", {"meter_end": "110"})
        self.assertEqual(res.status_code, 409)
        self.assertEqual(res.json()["error"]["code"], "not_started")
        self.assertFalse(Invoice.objects.exists())

    def test_billable_vs_downtime_math_and_invoice_follows_authorised_hours(self):
        booking = self.scheduled(qty=4)
        self.run_job(booking, hours=4, pause_minutes=60)
        ex = JobExecution.objects.get(booking=booking)
        self.assertEqual(ex.downtime_hours, D("1.00"))
        self.assertEqual(ex.productive_hours, D("3.00"))
        self.assertEqual(ex.billable_hours, D("3.00"))
        self.assertEqual(ex.engine_hours, D("3.00"))  # meter diff, a separate figure from elapsed
        self.assertIsNone(ex.approved_hours)
        booking.refresh_from_db()
        invoice = Invoice.objects.get(booking=booking)
        self.assertEqual((booking.status, booking.actual_quantity, invoice.total_amount), ("completed", D("3.00"), D("3000.00")))
        self.assertEqual(self.fleet["tractor"].__class__.objects.get(pk=self.fleet["tractor"].pk).engine_hours, D("103.0"))

        # Manager decides the stuck hour is billable (e.g. the farmer's tractor path was flooded): invoice re-based.
        down = JobDowntime.objects.get(execution=ex)
        res = self.mgr.post(f"{API}/fieldwork/executions/{ex.id}/verify/",
                            {"downtime": [{"id": down.id, "billable": True}], "note": "Flooded access"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        ex.refresh_from_db()
        self.assertEqual((ex.status, ex.approved_hours, ex.billable_hours), ("verified", D("4.00"), D("4.00")))
        self.assertEqual(Invoice.objects.get(booking=booking).total_amount, D("4000.00"))
        self.assertEqual(Invoice.objects.filter(booking=booking).count(), 1)

    def test_duplicate_completion_and_confirmation_create_one_invoice(self):
        booking = self.scheduled()
        self.run_job(booking, hours=3)
        for _ in range(3):
            self.assertEqual(self.post(booking, "complete", {"meter_end": "103", "at": timezone.now().isoformat()}).status_code, 200)
            self.assertEqual(self.post(booking, "confirm", {"name": "Test Farmer"}).status_code, 200)
        self.assertEqual(Invoice.objects.filter(booking=booking).count(), 1)
        self.assertEqual(Invoice.objects.get(booking=booking).total_amount, D("3000.00"))

    def test_no_invoice_before_farmer_confirms(self):
        booking = self.scheduled()
        self.run_job(booking, hours=3, confirm=False)
        self.assertFalse(Invoice.objects.exists())
        self.assertEqual(Booking.objects.get(pk=booking.pk).status, "in_progress")
        self.post(booking, "confirm", {"name": "  "})
        self.assertFalse(Invoice.objects.exists())
        self.assertEqual(self.post(booking, "confirm", {"name": "Ram Patel"}).status_code, 200)
        self.assertEqual(Invoice.objects.count(), 1)

    def test_area_difference_goes_to_manager_neutrally(self):
        bigha = LandUnit.objects.create(code="bigha", name="Bigha", acres_per_unit=D("0.25"))
        field = FarmField.objects.create(farmer=self.farmer, name="Black soil plot", village=Village.objects.first(),
                                         original_area=D("12"), original_unit=bigha, conversion_factor_used=D("0.25"),
                                         declared_acres=D("3.00"))
        field2 = FarmField.objects.create(farmer=self.farmer, name="Big plot", village=Village.objects.first(),
                                          original_area=D("12"), original_unit=LandUnit.objects.get(code="acre"),
                                          conversion_factor_used=D("1"), declared_acres=D("12.00"))
        booking = self.scheduled("seed", 3)
        booking.field = field2
        booking.save()
        self.run_job(booking, hours=2, acres="3.00")
        ex = JobExecution.objects.get(booking=booking)
        self.assertEqual(ex.status, "disputed")
        self.assertEqual(ex.area_difference_pct, D("-75.0"))
        self.assertNotIn("fraud", ex.review_reason.lower())
        self.assertFalse(Invoice.objects.exists())  # not billed until a manager decides
        res = self.mgr.post(f"{API}/fieldwork/executions/{ex.id}/verify/", {"accept": "recorded", "note": "Re-measured: 3 acres"}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(Invoice.objects.get(booking=booking).total_amount, D("2700.00"))  # 3 acres x 900, the recorded basis
        self.assertEqual(Booking.objects.get(pk=booking.pk).actual_quantity, D("3.00"))
        self.assertIsNotNone(field)

    def test_manager_can_choose_the_declared_area(self):
        field = FarmField.objects.create(farmer=self.farmer, name="Plot", village=Village.objects.first(),
                                         original_area=D("8"), original_unit=LandUnit.objects.create(code="acre2", name="A", acres_per_unit=D("1")),
                                         conversion_factor_used=D("1"), declared_acres=D("8.00"))
        booking = self.scheduled("seed", 4)
        booking.field = field
        booking.save()
        self.run_job(booking, hours=2, acres="4.00")
        ex = JobExecution.objects.get(booking=booking)
        self.mgr.post(f"{API}/fieldwork/executions/{ex.id}/verify/", {"accept": "declared"}, format="json")
        self.assertEqual(Invoice.objects.get(booking=booking).total_amount, D("7200.00"))

    def test_verification_cannot_drop_invoice_below_paid(self):
        from finance.services import record_payment

        booking = self.scheduled()
        self.run_job(booking, hours=4, pause_minutes=60)
        invoice = Invoice.objects.get(booking=booking)
        record_payment(invoice, amount=D("3000"), method="cash")
        ex = JobExecution.objects.get(booking=booking)
        res = self.mgr.post(f"{API}/fieldwork/executions/{ex.id}/verify/", {"approved_hours": "1"}, format="json")
        self.assertEqual(res.status_code, 409)
        self.assertEqual(res.json()["error"]["code"], "below_paid")


class SyncTests(FieldBase):
    def sync(self, ops, client=None):
        return (client or self.op).post(f"{API}/fieldwork/sync/", {"operations": ops}, format="json")

    def test_replay_is_idempotent(self):
        booking = self.scheduled()
        start = {"op_id": str(uuid.uuid4()), "type": "start", "booking_id": booking.id, "payload": {"meter_start": "50"}}
        fuel = {"op_id": str(uuid.uuid4()), "type": "fuel", "booking_id": booking.id, "payload": {"litres": "12.5", "meter_reading": "50"}}
        first = self.sync([start, fuel]).json()
        self.assertEqual([r["status"] for r in first["results"]], ["applied", "applied"])
        again = self.sync([start, fuel]).json()
        self.assertEqual([r["status"] for r in again["results"]], ["applied", "applied"])
        self.assertTrue(all(r["replayed"] for r in again["results"]))
        self.assertEqual(FuelLog.objects.count(), 1)
        self.assertEqual(JobExecution.objects.count(), 1)
        self.assertEqual(SyncOperation.objects.count(), 2)

    def test_whole_offline_job_replayed_twice_bills_once(self):
        booking = self.scheduled()
        t0 = timezone.now() - timedelta(hours=5)
        stamp = lambda h: (t0 + timedelta(hours=h)).isoformat()
        ops = [
            {"op_id": str(uuid.uuid4()), "type": "start", "booking_id": booking.id, "timestamp": stamp(0), "payload": {"meter_start": "10"}},
            {"op_id": str(uuid.uuid4()), "type": "pause", "booking_id": booking.id, "timestamp": stamp(1), "payload": {"reason": "stuck"}},
            {"op_id": str(uuid.uuid4()), "type": "resume", "booking_id": booking.id, "timestamp": stamp(2), "payload": {}},
            {"op_id": str(uuid.uuid4()), "type": "complete", "booking_id": booking.id, "timestamp": stamp(4), "payload": {"meter_end": "13"}},
            {"op_id": str(uuid.uuid4()), "type": "confirm", "booking_id": booking.id, "timestamp": stamp(4.1), "payload": {"name": "Farmer"}},
        ]
        for _ in range(2):
            res = self.sync(ops).json()
            self.assertTrue(all(r["status"] == "applied" for r in res["results"]), res)
        ex = JobExecution.objects.get(booking=booking)
        self.assertEqual((ex.downtime_hours, ex.productive_hours), (D("1.00"), D("3.00")))
        self.assertEqual(ex.start_at, t0.replace(microsecond=ex.start_at.microsecond))
        self.assertEqual(Invoice.objects.filter(booking=booking).count(), 1)

    def test_conflict_when_office_already_completed_the_job(self):
        booking = self.scheduled()
        self.mgr.post(f"{API}/bookings/{booking.id}/start/")
        self.mgr.post(f"{API}/bookings/{booking.id}/complete/", {"actual_quantity": "4"}, format="json")  # office closes it
        res = self.sync([{"op_id": str(uuid.uuid4()), "type": "start", "booking_id": booking.id, "payload": {"meter_start": "5"}}]).json()
        self.assertEqual(res["results"][0]["status"], "conflict")
        self.assertEqual(res["results"][0]["code"], "job_completed_by_office")
        self.assertFalse(JobExecution.objects.exists())
        listed = self.mgr.get(f"{API}/fieldwork/sync-conflicts/").json()
        self.assertEqual(len(listed), 1)
        self.assertEqual(self.mgr.post(f"{API}/fieldwork/sync-conflicts/{listed[0]['id']}/resolve/").status_code, 200)
        self.assertEqual(self.mgr.get(f"{API}/fieldwork/sync-conflicts/").json(), [])

    def test_conflict_when_job_already_verified(self):
        booking = self.scheduled()
        self.run_job(booking, hours=3)
        ex = JobExecution.objects.get(booking=booking)
        self.mgr.post(f"{API}/fieldwork/executions/{ex.id}/verify/", {}, format="json")
        res = self.sync([{"op_id": str(uuid.uuid4()), "type": "pause", "booking_id": booking.id, "payload": {}}]).json()
        self.assertEqual(res["results"][0]["code"], "job_verified")
        self.assertEqual(res["results"][0]["status"], "conflict")

    def test_one_bad_op_does_not_poison_the_batch(self):
        booking = self.scheduled()
        ops = [
            {"op_id": str(uuid.uuid4()), "type": "complete", "booking_id": booking.id, "payload": {"meter_end": "5"}},  # not started
            {"op_id": str(uuid.uuid4()), "type": "start", "booking_id": booking.id, "payload": {"meter_start": "5"}},
            {"op_id": str(uuid.uuid4()), "type": "fuel", "booking_id": booking.id, "payload": {"litres": "-4"}},
        ]
        res = self.sync(ops).json()["results"]
        self.assertEqual([r["status"] for r in res], ["rejected", "applied", "rejected"])
        self.assertEqual(JobExecution.objects.count(), 1)

    def test_photo_and_signature_sent_as_text_are_validated(self):
        import base64

        booking = self.scheduled()
        self.post(booking, "start", {"meter_start": "1"})
        good = "data:image/jpeg;base64," + base64.b64encode(png_bytes(fmt="JPEG")).decode()
        junk = "data:image/jpeg;base64," + base64.b64encode(b"not an image at all").decode()
        res = self.sync([
            {"op_id": str(uuid.uuid4()), "type": "photo", "booking_id": booking.id, "payload": {"image_data": good, "kind": "field_start"}},
            {"op_id": str(uuid.uuid4()), "type": "photo", "booking_id": booking.id, "payload": {"image_data": junk}},
        ]).json()["results"]
        self.assertEqual([r["status"] for r in res], ["applied", "rejected"])
        self.assertEqual(JobExecution.objects.get(booking=booking).photos.count(), 1)


class UploadValidationTests(FieldBase):
    def started(self):
        booking = self.scheduled()
        self.post(booking, "start", {"meter_start": "1"})
        return booking

    def test_photo_type_and_size_limits(self):
        booking = self.started()
        ok = self.post(booking, "photo", {"image": SimpleUploadedFile("a.png", png_bytes(), "image/png"), "kind": "field_end"}, fmt="multipart")
        self.assertEqual(ok.status_code, 200, ok.content)
        self.assertEqual(len(ok.json()["execution"]["photos"]), 1)
        fake = self.post(booking, "photo", {"image": SimpleUploadedFile("a.png", b"hello text", "image/png")}, fmt="multipart")
        self.assertEqual(fake.status_code, 400)
        gif = io.BytesIO()
        Image.new("RGB", (4, 4)).save(gif, "GIF")
        wrong_type = self.post(booking, "photo", {"image": SimpleUploadedFile("a.gif", gif.getvalue(), "image/gif")}, fmt="multipart")
        self.assertEqual(wrong_type.status_code, 400)
        with self.settings(FIELDWORK_RULES={"photo_max_bytes": 100}):
            big = self.post(booking, "photo", {"image": SimpleUploadedFile("a.png", png_bytes((200, 200)), "image/png")}, fmt="multipart")
            self.assertEqual(big.status_code, 413)

    def test_signature_must_be_small_png(self):
        booking = self.started()
        self.post(booking, "complete", {"meter_end": "3", "at": (timezone.now()).isoformat()})
        jpeg = self.post(booking, "confirm", {"name": "Ram", "signature": SimpleUploadedFile("s.jpg", png_bytes(fmt="JPEG"), "image/jpeg")}, fmt="multipart")
        self.assertEqual(jpeg.status_code, 400)
        with self.settings(FIELDWORK_RULES={"signature_max_bytes": 50}):
            self.assertEqual(self.post(booking, "confirm", {"name": "Ram", "signature": SimpleUploadedFile("s.png", png_bytes((300, 300)), "image/png")}, fmt="multipart").status_code, 413)
        ok = self.post(booking, "confirm", {"name": "Ram", "signature": SimpleUploadedFile("s.png", png_bytes(), "image/png")}, fmt="multipart")
        self.assertEqual(ok.status_code, 200, ok.content)
        self.assertTrue(JobExecution.objects.get(booking=booking).signature_data)
        self.assertTrue(ok.json()["execution"]["farmer_confirmed"])


class BreakdownTests(FieldBase):
    def test_clear_error_when_breakdown_module_missing(self):
        booking = self.scheduled()
        self.post(booking, "start", {"meter_start": "1"})
        with mock.patch.dict(sys.modules, {"fleet.services": None}):
            res = self.post(booking, "breakdown", {"description": "Belt snapped"})
        self.assertEqual(res.status_code, 503)
        self.assertEqual(res.json()["error"]["code"], "breakdown_unavailable")
        self.assertEqual(JobExecution.objects.get(booking=booking).status, "running")

    def test_breakdown_pauses_job_and_calls_fleet(self):
        booking = self.scheduled()
        self.post(booking, "start", {"meter_start": "1"})
        calls = []
        fake = SimpleNamespace(report_breakdown=lambda eid, user, desc, sev, lat=None, lon=None, photo=None: calls.append((eid, desc, sev)))
        with mock.patch.dict(sys.modules, {"fleet.services": fake}):
            res = self.post(booking, "breakdown", {"description": "Belt snapped", "severity": "critical"})
        self.assertEqual(res.status_code, 200, res.content)
        self.assertEqual(calls[0][1:], ("Belt snapped", "critical"))
        self.assertEqual(res.json()["execution"]["status"], "paused")


class FuelTests(FieldBase):
    def fill(self, hours_ago, litres, meter, tractor=None, price="90"):
        tractor = tractor or self.fleet["tractor"]
        return services.record_fuel(equipment=tractor, litres=D(str(litres)), cost_per_litre=D(price), meter_reading=D(str(meter)),
                                    filled_at=timezone.now() - timedelta(hours=hours_ago))

    def test_total_is_derived_and_validated(self):
        tractor = self.fleet["tractor"]
        log = services.record_fuel(equipment=tractor, litres=D("20.5"), cost_per_litre=D("91.25"))
        self.assertEqual(log.total_cost, D("1870.63"))
        res = self.mgr.post(f"{API}/fuel-logs/", {"equipment": tractor.id, "litres": "10", "cost_per_litre": "90", "total_cost": "500"}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(res.json()["error"]["code"], "total_mismatch")
        self.assertEqual(self.mgr.post(f"{API}/fuel-logs/", {"equipment": tractor.id, "litres": "0", "cost_per_litre": "90"}, format="json").status_code, 400)
        ok = self.mgr.post(f"{API}/fuel-logs/", {"equipment": tractor.id, "litres": "10", "total_cost": "900"}, format="json")
        self.assertEqual(ok.status_code, 201, ok.content)
        self.assertEqual(ok.json()["cost_per_litre"], 90.0)

    def test_efficiency_and_spike_flag(self):
        for i, (h, l, m) in enumerate([(100, 40, 100), (80, 40, 110), (60, 41, 120), (40, 39, 130), (20, 90, 140)]):
            self.fill(h, l, m)
        stats, flags = services.analyse_machine_fuel(FuelLog.objects.all())
        # 4 intervals: 40/10, 41/10, 39/10, 90/10 -> 210 L over 40 h
        self.assertEqual(stats["litres_per_hour"], D("5.25"))
        self.assertEqual(len(flags), 1)
        flagged = list(flags.values())[0][0]
        self.assertEqual(flagged["rule"], "consumption_spike")
        self.assertNotIn("theft", flagged["message"].lower())
        self.assertIn("For review", flagged["message"])

    def test_repeat_fill_without_hours_flagged_and_review_clears_it(self):
        self.fill(20, 40, 100)
        self.fill(5, 35, 100.3)
        res = self.mgr.get(f"{API}/fuel-logs/flagged/").json()
        self.assertEqual(len(res), 1)
        self.assertEqual(res[0]["flags"][0]["rule"], "repeat_fill")
        cleared = self.mgr.post(f"{API}/fuel-logs/{res[0]['id']}/review/", {"status": "cleared", "note": "Second tank for the rotavator"}, format="json")
        self.assertEqual(cleared.json()["flags"], [])
        self.assertEqual(self.mgr.get(f"{API}/fuel-logs/flagged/").json(), [])

    def test_summary_spend_by_machine_and_normal_fills_not_flagged(self):
        for h, m in [(60, 100), (40, 110), (20, 120)]:
            self.fill(h, 40, m)
        s = self.mgr.get(f"{API}/fuel-logs/summary/").json()
        self.assertEqual(s["machines"][0]["spend"], 10800.0)
        self.assertEqual(s["machines"][0]["litres_per_hour"], 4.0)
        self.assertEqual(s["totals"]["flagged"], 0)

    def test_operator_logs_fuel_against_job_machine_and_sees_no_cost(self):
        booking = self.scheduled()
        self.post(booking, "start", {"meter_start": "100"})
        res = self.post(booking, "fuel", {"litres": "25", "meter_reading": "101"})
        self.assertEqual(res.status_code, 200, res.content)
        log = FuelLog.objects.get()
        self.assertEqual((log.booking_id, log.equipment_id, log.operator_id), (booking.id, self.fleet["tractor"].id, self.operator.id))
        self.assertGreater(log.total_cost, 0)
        self.assertEqual(res.json()["execution"]["fuel_litres"], 25.0)
        other = Equipment.objects.create(code="X1", name="Unrelated", category="tractor")
        bad = self.post(booking, "fuel", {"litres": "5", "equipment": other.id})
        self.assertEqual(bad.status_code, 400)
