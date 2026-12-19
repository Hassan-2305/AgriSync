import threading
from datetime import timedelta
from unittest import mock

from django.db import IntegrityError, connection, transaction
from django.test import TestCase, TransactionTestCase
from django.utils import timezone

from bookings import services as booking_services
from bookings.models import Booking
from config.exceptions import BusinessError
from config.testing import book, make_farmer, make_fleet, make_services, tomorrow
from scheduling import scheduler
from scheduling.models import Reservation


class SchedulerTests(TestCase):
    def setUp(self):
        self.farmer = make_farmer()
        self.svc = make_services()
        self.fleet = make_fleet()

    def test_seed_drilling_allocates_tractor_seed_drill_and_operator_together(self):
        booking = book(self.farmer, self.svc["seed"], 6)  # 6 acres / 2 per hour = 3 h
        result = scheduler.allocate_booking(booking)
        self.assertTrue(result.scheduled, result.message)
        booking.refresh_from_db()
        self.assertEqual(booking.status, "scheduled")
        reserved = Reservation.objects.filter(booking=booking)
        self.assertEqual(reserved.count(), 3)
        self.assertEqual({r.equipment.code for r in reserved if r.equipment}, {"TR-T1", "SD-T1"})
        self.assertEqual([r.operator.name for r in reserved if r.operator], ["Test Operator"])
        self.assertEqual(timezone.localtime(booking.scheduled_start).hour, 6)  # earliest slot of the day

    def test_second_booking_is_pushed_after_the_first_without_overlap(self):
        first = book(self.farmer, self.svc["seed"], 6)
        second = book(self.farmer, self.svc["seed"], 4)
        scheduler.allocate_booking(first)
        scheduler.allocate_booking(second)
        first.refresh_from_db(), second.refresh_from_db()
        self.assertEqual(second.status, "scheduled")
        self.assertGreaterEqual(second.scheduled_start, first.scheduled_end)  # half-open: may start exactly at the end
        self.assertEqual(second.scheduled_start, first.scheduled_end)

    def test_overlap_rule_is_half_open(self):
        t = timezone.now()
        self.assertFalse(scheduler.overlaps(t, t + timedelta(hours=2), t + timedelta(hours=2), t + timedelta(hours=3)))
        self.assertTrue(scheduler.overlaps(t, t + timedelta(hours=2), t + timedelta(hours=1), t + timedelta(hours=3)))

    def test_database_rejects_overlapping_reservations_even_if_code_is_bypassed(self):
        booking = book(self.farmer, self.svc["seed"], 6)
        other = book(self.farmer, self.svc["seed"], 2)
        start = timezone.now() + timedelta(days=2)
        Reservation.objects.create(booking=booking, equipment=self.fleet["tractor"], start=start, end=start + timedelta(hours=3))
        with self.assertRaises(IntegrityError), transaction.atomic():
            Reservation.objects.create(booking=other, equipment=self.fleet["tractor"], start=start + timedelta(hours=1), end=start + timedelta(hours=2))
        # touching ranges are fine
        Reservation.objects.create(booking=other, equipment=self.fleet["tractor"], start=start + timedelta(hours=3), end=start + timedelta(hours=4))

    def test_equipment_under_maintenance_is_excluded(self):
        self.fleet["combine"].status = "maintenance"
        self.fleet["combine"].save()
        result = scheduler.allocate_booking(book(self.farmer, self.svc["combine"], 6))
        self.assertFalse(result.scheduled)
        self.assertIn("combine harvester", result.message.lower())
        self.assertEqual(Booking.objects.get(pk=result.booking.pk).status, "pending")

    def test_incompatible_tractor_is_not_used(self):
        self.fleet["seed_drill"].compatible_tractors.clear()  # nothing may pull this drill
        result = scheduler.allocate_booking(book(self.farmer, self.svc["seed"], 4))
        self.assertFalse(result.scheduled)

    def test_operator_must_be_active_skilled_and_on_shift(self):
        operator = self.fleet["operator"]
        operator.is_active = False
        operator.save()
        self.assertFalse(scheduler.allocate_booking(book(self.farmer, self.svc["seed"], 4)).scheduled)
        operator.is_active, operator.skills = True, ["tractor"]  # no seed_drill skill
        operator.save()
        self.assertFalse(scheduler.allocate_booking(book(self.farmer, self.svc["seed"], 4)).scheduled)
        operator.skills, operator.shift_start, operator.shift_end = ["tractor", "seed_drill"], "10:00", "12:00"
        operator.save()
        booking = book(self.farmer, self.svc["seed"], 2)  # 1 hour
        result = scheduler.allocate_booking(booking)
        self.assertTrue(result.scheduled)
        self.assertEqual(timezone.localtime(result.plan.start).hour, 10)  # pushed into the operator's shift

    def test_small_tools_need_no_operator(self):
        self.fleet["operator"].delete()
        result = scheduler.allocate_booking(book(self.farmer, self.svc["tools"], 2))
        self.assertTrue(result.scheduled, result.message)
        self.assertEqual(Reservation.objects.filter(booking=result.booking, operator__isnull=False).count(), 0)

    def test_needed_by_deadline_is_a_hard_limit(self):
        blocker = book(self.farmer, self.svc["combine"], 18)  # 12 h: fills the whole day
        scheduler.allocate_booking(blocker)
        urgent = book(self.farmer, self.svc["combine"], 3, needed_by=tomorrow())
        result = scheduler.allocate_booking(urgent)
        self.assertFalse(result.scheduled)
        self.assertIn("No free slot", result.message)

    def test_allocation_is_atomic_if_saving_fails_half_way(self):
        booking = book(self.farmer, self.svc["seed"], 6)
        real_save = Reservation.objects.bulk_create

        def explode_after_partial_write(rows, *a, **kw):
            real_save(rows[:1])  # first reservation is written...
            raise RuntimeError("boom")  # ...then the transaction blows up

        with mock.patch.object(Reservation.objects, "bulk_create", side_effect=explode_after_partial_write):
            with self.assertRaises(RuntimeError):
                scheduler.allocate_booking(booking)
        self.assertEqual(Reservation.objects.count(), 0)  # nothing half-written
        self.assertEqual(Booking.objects.get(pk=booking.pk).status, "pending")

    def test_cancelling_releases_reservations_so_slot_can_be_reused(self):
        first = book(self.farmer, self.svc["seed"], 6)
        scheduler.allocate_booking(first)
        booking_services.cancel_booking(first)
        self.assertEqual(Reservation.objects.filter(booking=first).count(), 0)
        again = book(self.farmer, self.svc["seed"], 6)
        scheduler.allocate_booking(again)
        again.refresh_from_db()
        self.assertEqual(timezone.localtime(again.scheduled_start).hour, 6)

    def test_batch_run_is_first_come_first_served(self):
        older = book(self.farmer, self.svc["seed"], 6)
        newer = book(self.farmer, self.svc["seed"], 6)
        results = scheduler.allocate_pending_bookings()
        self.assertEqual([r.booking.id for r in results], [older.id, newer.id])
        older.refresh_from_db(), newer.refresh_from_db()
        self.assertLess(older.scheduled_start, newer.scheduled_start)

    def test_manual_start_must_be_free(self):
        first = book(self.farmer, self.svc["seed"], 6)
        scheduler.allocate_booking(first)
        first.refresh_from_db()
        clash = book(self.farmer, self.svc["seed"], 2)
        result = scheduler.allocate_booking(clash, fixed_start=first.scheduled_start + timedelta(hours=1))
        self.assertFalse(result.scheduled)


class ConcurrentAllocationTests(TransactionTestCase):
    """Real PostgreSQL, real threads: simultaneous allocations must never double-book the same resources."""

    def test_parallel_allocations_never_overlap(self):
        farmer, svc, fleet = make_farmer(), make_services(), make_fleet()
        bookings = [book(farmer, svc["seed"], 6) for _ in range(4)]  # each needs the ONLY tractor/drill/operator
        outcomes, errors = [], []

        def worker(booking_id):
            try:
                outcomes.append(scheduler.allocate_booking(Booking.objects.get(pk=booking_id)).scheduled)
            except Exception as exc:  # noqa: BLE001 - surface any failure in the assertion below
                errors.append(exc)
            finally:
                connection.close()

        threads = [threading.Thread(target=worker, args=(b.id,)) for b in bookings]
        [t.start() for t in threads]
        [t.join() for t in threads]

        self.assertEqual(errors, [])
        self.assertEqual(outcomes.count(True), 4)  # all fit - one after another
        windows = sorted((r.start, r.end) for r in Reservation.objects.filter(equipment=fleet["tractor"]))
        self.assertEqual(len(windows), 4)
        for (_, end_a), (start_b, _) in zip(windows, windows[1:]):
            self.assertLessEqual(end_a, start_b)  # no overlaps


# =============================================================== v2 engine tests

from decimal import Decimal as D  # noqa: E402

from rest_framework.test import APIClient  # noqa: E402

from config.testing import make_users  # noqa: E402
from farmers.models import Farmer, LandUnit, Village  # noqa: E402
from scheduling.models import OperatorLeave, SchedulePlan, SchedulingConfig  # noqa: E402


def farmer_at(name, village_name, lat, lon, phone):
    village, _ = Village.objects.get_or_create(name=village_name, defaults=dict(latitude=D(str(lat)), longitude=D(str(lon))))
    acre, _ = LandUnit.objects.get_or_create(code="acre", defaults=dict(name="Acre", acres_per_unit=D("1")))
    return Farmer.objects.create(name=name, phone=phone, village=village, land_area=D("5"), land_unit=acre)


class EngineV2Base(TestCase):
    def setUp(self):
        self.farmer = make_farmer()
        self.svc = make_services()
        self.fleet = make_fleet()


class OperatorLeaveTests(EngineV2Base):
    def test_operator_on_leave_is_a_hard_constraint(self):
        OperatorLeave.objects.create(operator=self.fleet["operator"], start_date=tomorrow(), end_date=tomorrow(), reason="Wedding")
        booking = book(self.farmer, self.svc["seed"], 4)
        result = scheduler.allocate_booking(booking)
        self.assertTrue(result.scheduled, result.message)
        self.assertEqual(timezone.localtime(result.plan.start).date(), tomorrow() + timedelta(days=1))

    def test_leave_reason_appears_in_the_failure_explanation(self):
        OperatorLeave.objects.create(operator=self.fleet["operator"], start_date=tomorrow(), end_date=tomorrow() + timedelta(days=30))
        result = scheduler.allocate_booking(book(self.farmer, self.svc["seed"], 4))
        self.assertFalse(result.scheduled)
        codes = {e["code"] for e in result.explanation["excluded"] if e["kind"] == "operator"}
        self.assertIn("on_leave", codes)
        self.assertEqual(Reservation.objects.count(), 0)


class TravelBufferTests(EngineV2Base):
    def setUp(self):
        super().setUp()
        self.near = farmer_at("Near", "NearVillage", 22.7196, 75.8577, "9000000001")   # at the depot
        self.far = farmer_at("Far", "FarVillage", 23.1696, 75.8577, "9000000002")      # ~50 km north => ~120 min estimate

    def test_travel_time_pushes_the_next_job_on_the_same_machine(self):
        first = scheduler.allocate_booking(book(self.near, self.svc["combine"], 6))   # 4 h at the depot village
        second = scheduler.allocate_booking(book(self.far, self.svc["combine"], 3))   # 2 h far away
        self.assertTrue(first.scheduled and second.scheduled)
        gap = second.plan.start - first.plan.end
        self.assertGreaterEqual(gap, timedelta(minutes=118))  # ~120 min estimated travel, never overlapping
        self.assertTrue(second.explanation["travel"]["estimate"])
        self.assertGreaterEqual(second.explanation["travel"]["minutes"], 118)

    def test_first_job_of_the_day_starts_from_the_depot(self):
        result = scheduler.allocate_booking(book(self.far, self.svc["combine"], 3))
        self.assertGreaterEqual(timezone.localtime(result.plan.start).hour, 8)  # 06:00 + ~2 h travel

    def test_buffer_can_be_switched_off_in_the_live_config(self):
        cfg = SchedulingConfig.load()
        cfg.travel_buffer_enabled = False
        cfg.save()
        result = scheduler.allocate_booking(book(self.far, self.svc["combine"], 3))
        self.assertEqual(timezone.localtime(result.plan.start).hour, 6)

    def test_missing_coordinates_skip_travel(self):
        result = scheduler.allocate_booking(book(self.farmer, self.svc["combine"], 3))  # village without lat/lon
        self.assertEqual(timezone.localtime(result.plan.start).hour, 6)
        self.assertIn("No coordinates", result.explanation["travel"]["note"])


class PreviewApplyTests(EngineV2Base):
    def test_preview_never_writes_reservations_or_changes_bookings(self):
        a, b = book(self.farmer, self.svc["seed"], 6), book(self.farmer, self.svc["seed"], 4)
        before = Reservation.objects.count()
        plan = scheduler.preview_plan()
        self.assertEqual(Reservation.objects.count(), before)
        self.assertEqual(set(Booking.objects.filter(pk__in=[a.pk, b.pk]).values_list("status", flat=True)), {"pending"})
        self.assertEqual(plan.summary["schedulable"], 2)
        first, second = plan.items
        self.assertLessEqual(first["end"], second["start"])  # the preview sees its own earlier choice
        self.assertTrue(first["explanation"]["reasons_selected"])
        self.assertIn("excluded", first["explanation"])

    def test_apply_writes_the_plan(self):
        a = book(self.farmer, self.svc["seed"], 6)
        plan = scheduler.apply_plan(scheduler.preview_plan())
        a.refresh_from_db()
        self.assertEqual(a.status, "scheduled")
        self.assertEqual(Reservation.objects.filter(booking=a).count(), 3)
        self.assertEqual(plan.status, "applied")
        self.assertEqual(len(plan.result["applied"]), 1)

    def test_apply_revalidates_and_reports_items_that_no_longer_fit(self):
        a, b = book(self.farmer, self.svc["seed"], 6), book(self.farmer, self.svc["combine"], 3)
        plan = scheduler.preview_plan()
        # Meanwhile the situation changes: someone books the only seed drill/tractor in that slot, and the combine breaks down.
        rival = book(self.farmer, self.svc["seed"], 6)
        scheduler.allocate_booking(rival)
        self.fleet["combine"].status = "maintenance"
        self.fleet["combine"].save()
        done = scheduler.apply_plan(plan)
        self.assertEqual(done.result["applied"], [])
        failed = {f["booking"]: f["reason"] for f in done.result["failed"]}
        self.assertEqual(set(failed), {a.id, b.id})
        self.assertIn("already reserved", failed[a.id])
        self.assertIn("maintenance", failed[b.id])
        a.refresh_from_db(), b.refresh_from_db()
        self.assertEqual((a.status, b.status), ("pending", "pending"))  # nothing silently re-planned

    def test_plan_cannot_be_applied_twice(self):
        book(self.farmer, self.svc["seed"], 6)
        plan = scheduler.preview_plan()
        scheduler.apply_plan(plan)
        with self.assertRaises(BusinessError):
            scheduler.apply_plan(plan)

    def test_partial_apply_only_touches_chosen_bookings(self):
        a, b = book(self.farmer, self.svc["seed"], 2), book(self.farmer, self.svc["combine"], 3)
        scheduler.apply_plan(scheduler.preview_plan(), booking_ids=[b.id])
        a.refresh_from_db(), b.refresh_from_db()
        self.assertEqual((a.status, b.status), ("pending", "scheduled"))


class QueueOrderTests(EngineV2Base):
    def test_critical_urgency_is_served_first_with_a_visible_reason(self):
        old = book(self.farmer, self.svc["seed"], 6)
        urgent = book(self.farmer, self.svc["seed"], 6, urgency=2, urgency_reason="Sowing window closing")
        results = scheduler.allocate_pending_bookings()
        self.assertEqual([r.booking.id for r in results], [urgent.id, old.id])
        old.refresh_from_db(), urgent.refresh_from_db()
        self.assertLess(urgent.scheduled_start, old.scheduled_start)
        q = results[0].explanation["queue"]
        self.assertEqual((q["position"], q["fair_position"]), (1, 2))
        self.assertIn("Critical", q["reason"])
        self.assertIn("Sowing window closing", q["reason"])

    def test_urgency_without_a_recorded_reason_cannot_jump_the_queue(self):
        old = book(self.farmer, self.svc["seed"], 6)
        cousin = book(self.farmer, self.svc["seed"], 6, urgency=2)  # asks for critical, gives no reason
        results = scheduler.allocate_pending_bookings()
        self.assertEqual([r.booking.id for r in results], [old.id, cousin.id])
        q = results[1].explanation["queue"]
        self.assertEqual(q["effective_urgency"], 0)
        self.assertIn("without a recorded reason", q["reason"])

    def test_urgency_can_be_disabled_to_restore_pure_fcfs(self):
        cfg = SchedulingConfig.load()
        cfg.urgency_enabled = False
        cfg.save()
        old = book(self.farmer, self.svc["seed"], 6)
        book(self.farmer, self.svc["seed"], 6, urgency=2)
        self.assertEqual(scheduler.allocate_pending_bookings()[0].booking.id, old.id)

    def test_aging_prevents_starvation(self):
        old = book(self.farmer, self.svc["seed"], 6)
        Booking.objects.filter(pk=old.pk).update(created_at=timezone.now() - timedelta(hours=100))
        urgent = book(self.farmer, self.svc["seed"], 6, urgency=1)
        order = [b.id for b, _ in __import__("scheduling.engine", fromlist=["x"]).queue_order(Booking.objects.filter(status="pending"))]
        self.assertEqual(order, [old.id, urgent.id])  # aged normal request is bumped to high and wins the FCFS tie


class HookTests(EngineV2Base):
    def test_weather_restriction_skips_the_day_and_says_so(self):
        blocked = tomorrow()
        with mock.patch("scheduling.engine._weather_restricted", side_effect=lambda v, d: (d == blocked, "heavy rain forecast")):
            result = scheduler.allocate_booking(book(self.farmer, self.svc["seed"], 4))
        self.assertTrue(result.scheduled)
        self.assertEqual(timezone.localtime(result.plan.start).date(), blocked + timedelta(days=1))
        self.assertTrue(any("heavy rain" in w for w in result.explanation["warnings"]))

    def test_missing_weather_module_means_not_restricted(self):
        from scheduling import engine
        self.assertEqual(engine._weather_restricted(1, tomorrow())[0], False)

    def test_fleet_service_overdue_blocks_allocation(self):
        with mock.patch("scheduling.engine._fleet_allocatable", side_effect=lambda m: (m.code != "TR-T1", "mandatory service overdue")):
            result = scheduler.allocate_booking(book(self.farmer, self.svc["seed"], 4))
        self.assertFalse(result.scheduled)
        self.assertIn("tractor", result.message.lower())


class RescheduleTests(EngineV2Base):
    def setUp(self):
        super().setUp()
        self.booking = book(self.farmer, self.svc["seed"], 6)
        scheduler.allocate_booking(self.booking)
        self.booking.refresh_from_db()

    def test_validate_move_is_a_dry_run(self):
        new = self.booking.scheduled_start + timedelta(days=1)
        out = scheduler.validate_move(self.booking, start=new)
        self.assertTrue(out["valid"], out["issues"])
        self.booking.refresh_from_db()
        self.assertEqual(timezone.localtime(self.booking.scheduled_start).date(), tomorrow())  # unchanged

    def test_validate_move_reports_conflicts(self):
        other = book(self.farmer, self.svc["seed"], 6)
        scheduler.allocate_booking(other)
        other.refresh_from_db()
        out = scheduler.validate_move(self.booking, start=other.scheduled_start)
        self.assertFalse(out["valid"])
        self.assertTrue(any(i["code"] == "booked" for i in out["issues"]))

    def test_reschedule_frees_old_slot_and_books_new_atomically(self):
        amount = self.booking.estimated_amount
        new = self.booking.scheduled_start + timedelta(days=1)
        scheduler.reschedule_booking(self.booking, start=new)
        self.booking.refresh_from_db()
        self.assertEqual(self.booking.scheduled_start, new)
        self.assertEqual(self.booking.status, "scheduled")
        self.assertEqual(Reservation.objects.filter(booking=self.booking).count(), 3)
        self.assertTrue(all(r.start == new for r in Reservation.objects.filter(booking=self.booking)))
        self.assertEqual(self.booking.estimated_amount, amount)  # price untouched by rescheduling
        again = book(self.farmer, self.svc["seed"], 6)
        self.assertTrue(scheduler.allocate_booking(again).scheduled)  # the freed slot is usable

    def test_invalid_reschedule_changes_nothing(self):
        old = self.booking.scheduled_start
        with self.assertRaises(BusinessError) as ctx:
            scheduler.reschedule_booking(self.booking, start=old - timedelta(days=5))
        self.assertEqual(ctx.exception.code, "reschedule_invalid")
        self.booking.refresh_from_db()
        self.assertEqual(self.booking.scheduled_start, old)
        self.assertEqual(Reservation.objects.filter(booking=self.booking).count(), 3)

    def test_in_progress_work_is_never_moved(self):
        Booking.objects.filter(pk=self.booking.pk).update(status="in_progress")
        with self.assertRaises(BusinessError):
            scheduler.reschedule_booking(self.booking, start=self.booking.scheduled_start + timedelta(days=1))


class ApiTests(EngineV2Base):
    def setUp(self):
        super().setUp()
        self.manager, self.op_user = make_users()
        self.fleet["operator"].user = self.op_user
        self.fleet["operator"].save()
        self.client = APIClient()

    def test_endpoints_are_manager_only(self):
        self.client.force_authenticate(self.op_user)
        for url in ("/api/v1/scheduling/preview/", "/api/v1/scheduling/apply/", "/api/v1/scheduling/reschedule/", "/api/v1/scheduling/validate-move/"):
            self.assertEqual(self.client.post(url, {}, format="json").status_code, 403, url)
        self.assertEqual(self.client.get("/api/v1/scheduling/leaves/").status_code, 403)
        self.assertEqual(self.client.get("/api/v1/scheduling/config/").status_code, 403)

    def test_preview_then_apply_over_http(self):
        book(self.farmer, self.svc["seed"], 6)
        self.client.force_authenticate(self.manager)
        plan = self.client.post("/api/v1/scheduling/preview/", {}, format="json").json()
        self.assertEqual(Reservation.objects.count(), 0)
        done = self.client.post("/api/v1/scheduling/apply/", {"plan_id": plan["id"]}, format="json").json()
        self.assertEqual(len(done["result"]["applied"]), 1)
        again = self.client.post("/api/v1/scheduling/apply/", {"plan_id": plan["id"]}, format="json")
        self.assertEqual(again.status_code, 409)
        self.assertEqual(again.json()["error"]["code"], "plan_not_open")

    def test_leave_crud_and_validation(self):
        self.client.force_authenticate(self.manager)
        op = self.fleet["operator"].id
        r = self.client.post("/api/v1/scheduling/leaves/", {"operator": op, "start_date": "2030-01-05", "end_date": "2030-01-01"}, format="json")
        self.assertEqual(r.status_code, 400)
        r = self.client.post("/api/v1/scheduling/leaves/", {"operator": op, "start_date": "2030-01-01", "end_date": "2030-01-05", "reason": "Festival"}, format="json")
        self.assertEqual(r.status_code, 201)

    def test_operator_only_sees_their_own_jobs(self):
        mine = book(self.farmer, self.svc["seed"], 6)
        scheduler.allocate_booking(mine)
        stranger = book(self.farmer, self.svc["tools"], 2)  # small tool, no operator: not theirs
        scheduler.allocate_booking(stranger)
        self.client.force_authenticate(self.op_user)
        rows = self.client.get("/api/v1/scheduling/reservations/").json()
        self.assertEqual({r["booking"] for r in rows}, {mine.id})
        board = self.client.get("/api/v1/scheduling/board/", {"date_from": str(tomorrow()), "date_to": str(tomorrow())}).json()
        self.assertEqual({r["booking"] for r in board["reservations"]}, {mine.id})
        self.assertNotIn("queue", board)

    def test_board_and_autopilot_are_built_from_data(self):
        pending = book(self.farmer, self.svc["seed"], 6, urgency=2, urgency_reason="Frost risk")
        self.client.force_authenticate(self.manager)
        board = self.client.get("/api/v1/scheduling/board/", {"date_from": str(tomorrow()), "date_to": str(tomorrow())}).json()
        self.assertEqual(board["queue"][0]["id"], pending.id)
        self.assertEqual(board["queue"][0]["urgency_label"], "critical")
        recs = self.client.get("/api/v1/scheduling/autopilot/").json()["recommendations"]
        self.assertTrue(any(r["id"] == "preview-batch" for r in recs))
        self.assertTrue(any(r["id"] == f"urgent-{pending.id}" for r in recs))

    def test_autopilot_flags_booking_on_a_machine_that_broke_down(self):
        booking = book(self.farmer, self.svc["combine"], 3)
        scheduler.allocate_booking(booking)
        self.fleet["combine"].status = "maintenance"
        self.fleet["combine"].save()
        self.client.force_authenticate(self.manager)
        recs = self.client.get("/api/v1/scheduling/autopilot/").json()["recommendations"]
        conflict = [r for r in recs if r["id"].startswith("conflict-")]
        self.assertEqual(len(conflict), 1)
        self.assertEqual(conflict[0]["severity"], "critical")
        self.assertIn("maintenance", conflict[0]["detail"])

    def test_config_patch_changes_engine_behaviour(self):
        self.client.force_authenticate(self.manager)
        r = self.client.patch("/api/v1/scheduling/config/", {"weight_travel": 3.5, "urgency_enabled": False}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(SchedulingConfig.load().weight_travel, 3.5)
        self.assertEqual(self.client.patch("/api/v1/scheduling/config/", {"weight_travel": -1}, format="json").status_code, 400)


class ConcurrentApplyTests(TransactionTestCase):
    def test_two_simultaneous_applies_of_one_plan_write_it_once(self):
        farmer, svc, fleet = make_farmer(), make_services(), make_fleet()
        booking = book(farmer, svc["seed"], 6)
        plan = scheduler.preview_plan()
        outcomes = []

        def worker():
            try:
                outcomes.append(scheduler.apply_plan(SchedulePlan.objects.get(pk=plan.pk)).status)
            except BusinessError as exc:
                outcomes.append(exc.code)
            finally:
                connection.close()

        threads = [threading.Thread(target=worker) for _ in range(2)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        self.assertEqual(sorted(outcomes), ["applied", "plan_not_open"])
        self.assertEqual(Reservation.objects.filter(booking=booking).count(), 3)
