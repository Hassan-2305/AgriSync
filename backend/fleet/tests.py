import threading
from datetime import datetime, timedelta
from unittest import mock
from decimal import Decimal as D

from django.db import IntegrityError, connection, transaction
from django.test import TestCase, TransactionTestCase
from django.utils import timezone
from rest_framework.test import APIClient

from accounts.models import User
from bookings import services as booking_services
from bookings.models import Booking
from config.exceptions import BusinessError
from config.testing import book, make_farmer, make_fleet, make_services, make_users
from equipment.models import Equipment, Operator
from scheduling import scheduler
from scheduling.models import Reservation

from . import recovery, services
from .models import BreakdownIncident, MaintenanceOrder, RecoveryItem, SparePart, StockMovement


class FrozenClock:
    """Pin timezone.now() so no test depends on the wall clock. Subclasses may set NOW_HM = (hour, minute) in IST."""
    NOW_DATE = (2026, 12, 18)
    NOW_HM = (10, 0)

    def _pre_setup(self):
        frozen = timezone.make_aware(datetime(*self.NOW_DATE, *self.NOW_HM))
        patcher = mock.patch("django.utils.timezone.now", return_value=frozen)
        patcher.start()
        self.addCleanup(patcher.stop)
        super()._pre_setup()


def machine(**kw):
    kw.setdefault("code", "TR-X")
    kw.setdefault("name", "Tractor X")
    kw.setdefault("category", "tractor")
    return Equipment.objects.create(**kw)


class MaintenanceStatusTests(FrozenClock, TestCase):
    def test_status_follows_actual_engine_hours(self):
        e = machine(engine_hours=D("1000"), next_service_hours=D("1200"), service_interval_hours=D("250"))
        self.assertEqual(services.maintenance_status(e), "healthy")
        e.engine_hours = D("1160")  # 40 h left, threshold = max(50, 10% of 250) = 50
        self.assertEqual(services.maintenance_status(e), "service_approaching")
        e.engine_hours = D("1202")  # 2 h past: inside the due grace window
        self.assertEqual(services.maintenance_status(e), "service_due")
        e.engine_hours = D("1280")
        self.assertEqual(services.maintenance_status(e), "service_overdue")
        e.status = "breakdown"
        self.assertEqual(services.maintenance_status(e), "breakdown")
        e.status = "under_repair"
        self.assertEqual(services.maintenance_status(e), "under_repair")

    def test_percentage_threshold_wins_for_long_intervals(self):
        e = machine(engine_hours=D("1000"), next_service_hours=D("1090"), service_interval_hours=D("1000"))
        self.assertEqual(services.maintenance_status(e), "service_approaching")  # 90 <= 10% of 1000

    def test_next_service_is_derived_from_last_service_plus_interval(self):
        e = machine(engine_hours=D("100"), last_service_hours=D("0"), service_interval_hours=D("250"))
        self.assertEqual(e.next_service_hours, D("250"))
        self.assertEqual(e.hours_to_service, D("150"))

    def test_mandatory_block_only_beyond_margin(self):
        e = machine(engine_hours=D("1280"), next_service_hours=D("1200"), mandatory_service_block=True, service_block_margin_hours=25)
        ok, reason = services.is_allocatable(e)
        self.assertFalse(ok)
        self.assertIn("80 engine hours past", reason)
        e.service_block_margin_hours = D("100")
        self.assertEqual(services.is_allocatable(e), (True, ""))
        e.service_block_margin_hours, e.mandatory_service_block = D("25"), False
        self.assertTrue(services.is_allocatable(e)[0])  # overdue but not mandatory: allowed (still flagged by status)

    def test_non_available_status_is_not_allocatable(self):
        for st in ("breakdown", "under_repair", "maintenance", "out_of_service"):
            ok, reason = services.is_allocatable(machine(code=f"T-{st}", status=st))
            self.assertFalse(ok)
            self.assertTrue(reason)

    def test_scheduler_will_not_use_mandatory_blocked_machine(self):
        # The scheduler gate (scheduling engineer) calls is_allocatable; assert the contract holds end-to-end.
        farmer, svc, fleet = make_farmer(), make_services(), make_fleet()
        fleet["combine"].engine_hours, fleet["combine"].next_service_hours = D("1500"), D("1400")
        fleet["combine"].mandatory_service_block = True
        fleet["combine"].save()
        result = scheduler.allocate_booking(book(farmer, svc["combine"], 3))
        self.assertFalse(result.scheduled)


class StockTests(FrozenClock, TestCase):
    def setUp(self):
        self.part = SparePart.objects.create(name="V-belt", sku="B-1", stock=3, min_stock=2, unit_cost=D("450"))

    def test_cannot_go_negative_in_service_or_database(self):
        with self.assertRaises(BusinessError) as ctx:
            services.consume_part(self.part.id, 4)
        self.assertEqual(ctx.exception.code, "insufficient_stock")
        with self.assertRaises(IntegrityError), transaction.atomic():
            SparePart.objects.filter(pk=self.part.pk).update(stock=-1)
        self.part.refresh_from_db()
        self.assertEqual(self.part.stock, 3)

    def test_movements_are_signed_and_audited(self):
        services.add_stock(self.part.id, 5)
        services.consume_part(self.part.id, 2)
        services.adjust_stock(self.part.id, 4)
        self.part.refresh_from_db()
        self.assertEqual(self.part.stock, 4)
        self.assertEqual(sorted(m.quantity for m in self.part.movements.all()), [-2, -2, 5])
        self.assertEqual([p.sku for p in services.low_stock_parts()], [])
        services.consume_part(self.part.id, 2)
        self.assertEqual([p.sku for p in services.low_stock_parts()], ["B-1"])

    def test_order_parts_are_consumed_all_or_nothing_and_block_repair(self):
        other = SparePart.objects.create(name="Filter", sku="F-1", stock=0, min_stock=1)
        e = machine()
        order = services.create_work_order(equipment=e, issue="snapped belt", kind="breakdown",
                                           parts=[{"part": self.part, "quantity": 2}, {"part": other, "quantity": 1}])
        self.assertEqual(order.status, "awaiting_parts")
        short = services.repair_blocked_by_parts(order)
        self.assertEqual([(s["sku"], s["short"]) for s in short], [("F-1", 1)])
        with self.assertRaises(BusinessError) as ctx:
            services.complete_order(order)
        self.assertEqual(ctx.exception.code, "parts_unavailable")
        self.part.refresh_from_db()
        self.assertEqual(self.part.stock, 3)  # nothing was taken
        services.add_stock(other.id, 1)
        self.assertEqual(services.repair_blocked_by_parts(order), [])
        services.complete_order(order)
        self.part.refresh_from_db(), other.refresh_from_db()
        self.assertEqual((self.part.stock, other.stock), (1, 0))

    def test_preventive_completion_resets_counters_and_restores_availability(self):
        e = machine(engine_hours=D("1300"), next_service_hours=D("1200"), service_interval_hours=D("250"), status="available")
        order = services.create_work_order(equipment=e, issue="service", kind="preventive", parts=[{"part": self.part, "quantity": 1}])
        order, short = services.start_repair(order)
        e.refresh_from_db()
        self.assertEqual((order.status, e.status), ("in_repair", "maintenance"))
        services.complete_order(order, actual_cost=D("900"))
        e.refresh_from_db()
        self.assertEqual((e.status, e.last_service_hours, e.next_service_hours), ("available", D("1300"), D("1550")))
        self.assertEqual(e.last_service_date, timezone.localdate())
        self.assertEqual(services.maintenance_status(e), "healthy")

    def test_start_repair_without_part_waits_instead_of_starting(self):
        e = machine()
        order = services.create_work_order(equipment=e, issue="x", kind="breakdown", parts=[{"part": self.part, "quantity": 9}])
        order, short = services.start_repair(order)
        self.assertEqual((order.status, short[0]["short"]), ("awaiting_parts", 6))
        banners = services.delay_banners()
        self.assertEqual(len(banners), 1)
        self.assertIn("waiting for V-belt", banners[0]["message"])


class StockConcurrencyTests(TransactionTestCase):
    def test_parallel_consumption_never_oversells(self):
        part = SparePart.objects.create(name="Bearing", sku="BR-1", stock=5, min_stock=1)
        results = []

        def worker():
            try:
                services.consume_part(part.id, 1)
                results.append("ok")
            except BusinessError:
                results.append("short")
            finally:
                connection.close()

        threads = [threading.Thread(target=worker) for _ in range(12)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        part.refresh_from_db()
        self.assertEqual(part.stock, 0)
        self.assertEqual(results.count("ok"), 5)
        self.assertEqual(results.count("short"), 7)
        self.assertEqual(StockMovement.objects.filter(part=part, kind="consume").count(), 5)


class RecoveryBase(FrozenClock, TestCase):
    def setUp(self):
        self.manager, self.op_user = make_users()
        self.farmer = make_farmer()
        self.svc = make_services()
        self.fleet = make_fleet()
        self.tractor2 = Equipment.objects.create(code="TR-T2", name="Spare tractor", category="tractor")
        self.fleet["seed_drill"].compatible_tractors.add(self.tractor2)
        self.booking = book(self.farmer, self.svc["seed"], 6)
        res = scheduler.allocate_booking(self.booking)
        assert res.scheduled, res.message
        self.booking.refresh_from_db()
        self.tractor = self.fleet["tractor"]

    def snapshot(self):
        return sorted((str((r.booking_id, r.equipment_id, r.operator_id, r.start, r.end)) for r in Reservation.objects.all()))

    def report(self, equipment=None):
        return services.report_breakdown((equipment or self.tractor).id, self.manager, "Hydraulic hose burst", "major")


class BreakdownReportTests(RecoveryBase):
    def test_report_marks_machine_down_creates_incident_order_and_lists_affected(self):
        incident, affected = self.report()
        self.tractor.refresh_from_db()
        self.assertEqual(self.tractor.status, "breakdown")
        self.assertEqual(incident.order.kind, "breakdown")
        self.assertEqual([a["booking"].id for a in affected], [self.booking.id])
        self.assertEqual(affected[0]["phase"], "upcoming")
        # idempotent: a retry returns the same incident, no duplicates
        again = self.report()
        self.assertEqual(again.incident.id, incident.id)
        self.assertFalse(again.created)
        self.assertEqual(BreakdownIncident.objects.count(), 1)

    def test_broken_machine_cannot_be_booked_again(self):
        self.report(self.fleet["tractor"])
        self.tractor2.status = "maintenance"
        self.tractor2.save()
        other = book(self.farmer, self.svc["seed"], 2)
        result = scheduler.allocate_booking(other)
        self.assertFalse(result.scheduled)
        self.assertFalse(Reservation.objects.filter(booking=other).exists())


class RecoveryProposalTests(RecoveryBase):
    def test_proposal_swaps_to_free_compatible_tractor_at_same_time_and_writes_nothing(self):
        incident, _ = self.report()
        before = self.snapshot()
        bookings_before = list(Booking.objects.values_list("id", "status", "scheduled_start"))
        proposal = recovery.build_proposal(incident, self.manager)
        self.assertEqual(self.snapshot(), before)  # a proposal never mutates live reservations
        self.assertEqual(list(Booking.objects.values_list("id", "status", "scheduled_start")), bookings_before)
        item = proposal.items.get()
        self.assertEqual((item.outcome, item.strategy, item.delay_minutes), ("recoverable", "substitute", 0))
        self.assertEqual([m["code"] for m in item.replacement["equipment"]], ["SD-T1", "TR-T2"] if item.replacement["equipment"][0]["code"] == "SD-T1" else ["TR-T2", "SD-T1"])
        self.assertEqual(item.replacement["operator"]["name"], "Test Operator")
        self.assertTrue(any("TR-T2" in r and "free and compatible" in r for r in item.reasons))
        self.assertIn("[DRAFT - not sent]", item.draft_message)
        self.assertEqual(proposal.summary["recoverable"], 1)

    def test_incompatible_spare_tractor_is_rejected_with_a_reason(self):
        self.fleet["seed_drill"].compatible_tractors.remove(self.tractor2)
        incident, _ = self.report()
        item = recovery.build_proposal(incident).items.get()
        # No compatible spare: cannot swap, cannot re-plan on the broken one -> unresolved, with the real reason
        self.assertEqual(item.outcome, "unresolved")
        self.assertTrue(any("TR-T2" in r and "not listed as compatible" in r for r in item.reasons))

    def test_unresolved_when_the_only_replacement_is_busy_all_horizon(self):
        # Block the spare tractor for every working day in the horizon.
        for d in range(0, 20):
            day = timezone.localdate() + timedelta(days=d)
            ws, we = scheduler.day_window(day)
            other = Booking.objects.create(
                farmer=self.farmer, service=self.svc["tools"], requested_date=day, quantity=1, estimated_duration_hours=1,
                agreed_rate=300, estimated_amount=300, status="scheduled")
            Reservation.objects.create(booking=other, equipment=self.tractor2, start=ws, end=we)
        incident, _ = self.report()
        proposal = recovery.build_proposal(incident)
        item = proposal.items.get()
        self.assertEqual(item.outcome, "unresolved")
        self.assertTrue(any("already booked" in r for r in item.reasons))
        self.assertEqual(proposal.summary["unresolved"], 1)
        self.assertIn("still arranging", item.draft_message)

    def test_later_slot_is_used_when_spare_is_busy_at_original_time(self):
        start, end = self.booking.scheduled_start, self.booking.scheduled_end
        blocker = Booking.objects.create(farmer=self.farmer, service=self.svc["tools"], requested_date=start.date(), quantity=1,
                                         estimated_duration_hours=1, agreed_rate=300, estimated_amount=300, status="scheduled")
        Reservation.objects.create(booking=blocker, equipment=self.tractor2, start=start, end=end)
        incident, _ = self.report()
        item = recovery.build_proposal(incident).items.get()
        self.assertEqual(item.outcome, "recoverable")
        self.assertEqual(item.strategy, "reschedule")
        self.assertEqual(item.delay_minutes, int((end - start).total_seconds() // 60))  # starts when the blocker ends

    def test_needed_by_is_a_hard_limit(self):
        start, end = self.booking.scheduled_start, self.booking.scheduled_end
        Booking.objects.filter(pk=self.booking.pk).update(needed_by=timezone.localtime(start).date())
        blocker = Booking.objects.create(farmer=self.farmer, service=self.svc["tools"], requested_date=start.date(), quantity=1,
                                         estimated_duration_hours=1, agreed_rate=300, estimated_amount=300, status="scheduled")
        ws, we = scheduler.day_window(timezone.localtime(start).date())
        Reservation.objects.create(booking=blocker, equipment=self.tractor2, start=ws, end=we)
        incident, _ = self.report()
        item = recovery.build_proposal(incident).items.get()
        self.assertEqual(item.outcome, "unresolved")
        self.assertTrue(any("needed-by" in r for r in item.reasons))


class RecoveryApproveTests(RecoveryBase):
    def test_approve_moves_reservations_off_the_broken_machine(self):
        incident, _ = self.report()
        proposal = recovery.build_proposal(incident)
        proposal = recovery.approve_proposal(proposal, self.manager)
        self.assertEqual(proposal.status, "approved")
        self.assertFalse(Reservation.objects.filter(equipment=self.tractor).exists())
        self.assertTrue(Reservation.objects.filter(booking=self.booking, equipment=self.tractor2).exists())
        self.assertEqual(proposal.items.get().apply_status, "applied")
        with self.assertRaises(BusinessError):  # cannot be applied twice
            recovery.approve_proposal(proposal, self.manager)

    def test_approve_revalidates_and_reports_items_that_no_longer_fit(self):
        incident, _ = self.report()
        proposal = recovery.build_proposal(incident)
        # Meanwhile somebody else takes the planned tractor for the same time.
        item = proposal.items.get()
        blocker = Booking.objects.create(farmer=self.farmer, service=self.svc["tools"], requested_date=timezone.localdate(), quantity=1,
                                         estimated_duration_hours=1, agreed_rate=300, estimated_amount=300, status="scheduled")
        Reservation.objects.create(booking=blocker, equipment=self.tractor2, start=self.booking.scheduled_start, end=self.booking.scheduled_end)
        before = Reservation.objects.filter(booking=self.booking).count()
        proposal = recovery.approve_proposal(proposal, self.manager)
        item.refresh_from_db()
        self.assertEqual(item.apply_status, "failed")
        self.assertIn("TR-T2", item.apply_message)
        self.assertEqual(proposal.status, "partially_applied")
        self.assertEqual(Reservation.objects.filter(booking=self.booking).count(), before)  # untouched

    def test_stale_proposal_is_rejected_for_a_second_approval_and_old_one_superseded(self):
        incident, _ = self.report()
        first = recovery.build_proposal(incident)
        second = recovery.build_proposal(incident)
        first.refresh_from_db()
        self.assertEqual(first.status, "superseded")
        with self.assertRaises(BusinessError):
            recovery.approve_proposal(first)
        self.assertEqual(second.status, "proposed")

    def test_in_progress_job_keeps_completed_work_and_plans_only_the_remainder(self):
        booking_services.start_booking(self.booking)
        incident, affected = self.report()
        self.assertEqual(affected[0]["phase"], "active")
        proposal = recovery.build_proposal(incident, done_overrides={self.booking.id: "2.5"})
        item = proposal.items.get()
        self.assertEqual((item.done_quantity, item.remaining_quantity, item.strategy), (D("2.5"), D("3.5"), "continuation"))
        self.assertEqual(item.outcome, "recoverable")
        old_reservations = Reservation.objects.filter(booking=self.booking).count()
        recovery.approve_proposal(proposal, self.manager)
        item.refresh_from_db()
        self.assertEqual(item.apply_status, "applied", item.apply_message)
        self.booking.refresh_from_db()
        self.assertEqual((self.booking.status, self.booking.actual_quantity), ("completed", D("2.5")))
        self.assertEqual(Reservation.objects.filter(booking=self.booking).count(), old_reservations)  # history kept
        item.refresh_from_db()
        cont = item.continuation_booking
        self.assertEqual((cont.quantity, cont.status, cont.farmer_id), (D("3.5"), "scheduled", self.farmer.id))
        self.assertTrue(Reservation.objects.filter(booking=cont, equipment=self.tractor2).exists())
        self.assertFalse(Reservation.objects.filter(booking=cont, equipment=self.tractor).exists())
        from finance.models import Invoice
        self.assertTrue(Invoice.objects.filter(booking=self.booking).exists())  # completed work is billed

    def test_waiting_farmers_drafts_are_listed_not_sent(self):
        incident, _ = self.report()
        proposal = recovery.build_proposal(incident)
        waiting = recovery.waiting_farmers(proposal)
        self.assertEqual(waiting[0]["farmer"], self.farmer.name)
        self.assertTrue(waiting[0]["messages"][0]["text"].startswith("[DRAFT - not sent]"))


class FleetApiPermissionTests(RecoveryBase):
    def setUp(self):
        super().setUp()
        self.op_profile = self.fleet["operator"]
        self.op_profile.user = self.op_user
        self.op_profile.save()
        self.mgr = APIClient()
        self.mgr.force_authenticate(self.manager)
        self.op = APIClient()
        self.op.force_authenticate(self.op_user)

    def test_operator_can_report_a_machine_on_their_own_job_only(self):
        ok = self.op.post("/api/v1/fleet/incidents/", {"equipment": self.tractor.id, "description": "Belt snapped", "severity": "major"}, format="json")
        self.assertEqual(ok.status_code, 201, ok.content)
        self.assertEqual(ok.json()["affected_count"], 1)
        self.assertIsNotNone(ok.json()["proposal_id"])
        self.assertEqual(ok.json()["incident"]["affected_bookings"], [])  # operators do not see the other farmers' bookings
        stranger = Equipment.objects.create(code="TR-Z", name="Not mine", category="tractor")
        denied = self.op.post("/api/v1/fleet/incidents/", {"equipment": stranger.id, "description": "x", "severity": "minor"}, format="json")
        self.assertEqual(denied.status_code, 403)

    def test_operator_cannot_approve_resolve_or_read_manager_data(self):
        inc = self.mgr.post("/api/v1/fleet/incidents/", {"equipment": self.tractor.id, "description": "Leak", "severity": "major"}, format="json").json()
        pid, iid = inc["proposal_id"], inc["incident"]["id"]
        self.assertEqual(self.op.post(f"/api/v1/fleet/recovery-proposals/{pid}/approve/").status_code, 403)
        self.assertEqual(self.op.post(f"/api/v1/fleet/incidents/{iid}/resolve/", {}, format="json").status_code, 403)
        self.assertEqual(self.op.get("/api/v1/fleet/work-orders/").status_code, 403)
        self.assertEqual(self.op.get("/api/v1/fleet/spare-parts/").status_code, 403)
        self.assertEqual(self.op.get("/api/v1/fleet/health/").status_code, 403)
        self.assertEqual(self.op.get("/api/v1/fleet/incidents/").json(), [])  # incident was reported by the manager
        self.assertEqual(self.mgr.post(f"/api/v1/fleet/recovery-proposals/{pid}/approve/").status_code, 200)

    def test_resolve_flow_restores_machine_and_blocks_on_missing_part(self):
        part = SparePart.objects.create(name="Hose", sku="H-1", stock=0)
        inc = self.mgr.post("/api/v1/fleet/incidents/", {"equipment": self.tractor.id, "description": "Hose burst", "severity": "critical"}, format="json").json()["incident"]
        self.mgr.patch(f"/api/v1/fleet/work-orders/{inc['order']}/", {"parts": [{"part": part.id, "quantity": 2}]}, format="json")
        blocked = self.mgr.post(f"/api/v1/fleet/incidents/{inc['id']}/resolve/", {}, format="json")
        self.assertEqual(blocked.status_code, 409)
        self.assertEqual(blocked.json()["error"]["code"], "parts_unavailable")
        self.mgr.post(f"/api/v1/fleet/spare-parts/{part.id}/add-stock/", {"quantity": 2}, format="json")
        ok = self.mgr.post(f"/api/v1/fleet/incidents/{inc['id']}/resolve/", {"resolution_notes": "Replaced hose"}, format="json")
        self.assertEqual(ok.status_code, 200, ok.content)
        self.tractor.refresh_from_db()
        self.assertEqual(self.tractor.status, "available")
        self.assertEqual(ok.json()["status"], "resolved")

    def test_health_endpoint_and_equipment_serializer_expose_maintenance_status(self):
        health = self.mgr.get("/api/v1/fleet/health/").json()
        self.assertEqual(len(health["machines"]), Equipment.objects.count())
        eq = self.mgr.get(f"/api/v1/equipment/{self.tractor.id}/").json()
        self.assertIn(eq["maintenance_status"], ("healthy", "service_approaching", "service_due", "service_overdue"))
        self.assertTrue(eq["allocatable"])


class _OutOfHoursRecovery:
    """A breakdown reported at any hour (evening, small hours) must still give a valid, approvable plan inside working hours."""

    def _assert_in_window(self, start, end):
        from scheduling import scheduler as sch
        ws, we = sch.day_window(timezone.localtime(start).date())
        self.assertTrue(ws <= start and end <= we, f"{start}-{end} outside {ws}-{we}")
        self.assertGreaterEqual(start, timezone.now())

    def test_in_progress_job_recovers_with_continuation_in_working_hours(self):
        booking_services.start_booking(self.booking)
        incident, _ = self.report()
        proposal = recovery.build_proposal(incident, done_overrides={self.booking.id: "2.5"})
        item = proposal.items.get()
        self.assertEqual((item.outcome, item.strategy), ("recoverable", "continuation"))
        self._assert_in_window(recovery._parse(item.replacement["start"]), recovery._parse(item.replacement["end"]))
        recovery.approve_proposal(proposal, self.manager)
        item.refresh_from_db()
        self.assertEqual(item.apply_status, "applied", item.apply_message)
        self.assertEqual(item.continuation_booking.quantity, D("3.5"))

    def test_upcoming_job_recovers_in_working_hours(self):
        incident, _ = self.report()
        proposal = recovery.build_proposal(incident)
        item = proposal.items.get()
        self.assertEqual(item.outcome, "recoverable")
        self._assert_in_window(recovery._parse(item.replacement["start"]), recovery._parse(item.replacement["end"]))
        recovery.approve_proposal(proposal, self.manager)
        item.refresh_from_db()
        self.assertEqual(item.apply_status, "applied", item.apply_message)


class RecoveryAt1000Tests(_OutOfHoursRecovery, RecoveryBase):
    NOW_HM = (10, 0)


class RecoveryAt1745Tests(_OutOfHoursRecovery, RecoveryBase):
    NOW_HM = (17, 45)


class RecoveryAt2207Tests(_OutOfHoursRecovery, RecoveryBase):
    NOW_HM = (22, 7)


class RecoveryAt0300Tests(_OutOfHoursRecovery, RecoveryBase):
    NOW_HM = (3, 0)
