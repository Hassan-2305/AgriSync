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
