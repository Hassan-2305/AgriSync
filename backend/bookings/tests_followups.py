from datetime import timedelta
from decimal import Decimal as D

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from bookings import followups, services
from bookings.models import Booking, FollowUp, Service
from config.testing import book, make_farmer, make_fleet, make_services, make_users


class FollowUpTests(TestCase):
    def setUp(self):
        self.manager, self.op_user = make_users()
        self.farmer, self.svc, self.fleet = make_farmer(), make_services(), make_fleet()
        self.reaper = Service.objects.create(code="straw", name="Straw Reaper", billing_unit="acre", unit_price=D("700"),
                                             required_categories=["tractor", "straw_reaper"], operator_skill="straw_reaper",
                                             acres_per_hour=D("2.5"))
        self.api = APIClient()
        self.api.force_authenticate(self.manager)

    def finish(self, service="combine", qty="4", actual="3.5"):
        b = book(self.farmer, self.svc[service], qty)
        Booking.objects.filter(pk=b.pk).update(status="in_progress", started_at=timezone.now() - timedelta(hours=3))
        b.refresh_from_db()
        services.complete_booking(b, actual_quantity=D(actual))
        return b

    def test_recommendation_created_once_even_if_completion_repeats(self):
        b = self.finish()
        services.complete_booking(b, actual_quantity=D("3.5"))  # idempotent retry
        self.assertEqual(FollowUp.objects.count(), 1)
        f = FollowUp.objects.get()
        self.assertEqual((f.status, f.recommended_quantity, f.target_service_id), ("recommended", D("3.50"), self.reaper.id))
        self.assertEqual(f.recommended_date, timezone.localdate() + timedelta(days=1))
        followups.recommend_followup(b)  # direct repeat is also safe
        self.assertEqual(FollowUp.objects.count(), 1)

    def test_none_for_non_combine_or_without_reaper_service(self):
        self.finish("seed", qty="4", actual="4")
        self.assertEqual(FollowUp.objects.count(), 0)
        self.reaper.is_active = False
        self.reaper.save()
        self.finish()
        self.assertEqual(FollowUp.objects.count(), 0)

    def test_confirm_is_idempotent_and_snapshots_price(self):
        self.finish()
        f = FollowUp.objects.get()
        booking = followups.confirm_followup(f, self.manager)
        self.assertEqual((booking.service_id, booking.farmer_id, booking.quantity, booking.agreed_rate, booking.estimated_amount),
                         (self.reaper.id, self.farmer.id, D("3.50"), D("700.00"), D("2450.00")))
        self.reaper.unit_price = D("900")
        self.reaper.save()
        again = followups.confirm_followup(f, self.manager)
        self.assertEqual(again.pk, booking.pk)
        self.assertEqual(Booking.objects.filter(service=self.reaper).count(), 1)
        f.refresh_from_db()
        self.assertEqual((f.status, f.created_booking_id, f.decided_by_id), ("confirmed", booking.pk, self.manager.id))

    def test_dismiss_then_confirm_rejected(self):
        self.finish()
        f = FollowUp.objects.get()
        followups.dismiss_followup(f, self.manager, "Farmer baled the straw")
        f.refresh_from_db()
        self.assertEqual((f.status, f.note), ("dismissed", "Farmer baled the straw"))
        res = self.api.post(f"/api/v1/followups/{f.id}/confirm/", {}, format="json")
        self.assertGreaterEqual(res.status_code, 400)

    def test_api_confirm_and_operator_forbidden(self):
        self.finish()
        f = FollowUp.objects.get()
        op = APIClient()
        op.force_authenticate(self.op_user)
        for method, url in [("get", "/api/v1/followups/"), ("get", "/api/v1/followups/summary/"),
                            ("post", f"/api/v1/followups/{f.id}/confirm/"), ("post", f"/api/v1/followups/{f.id}/dismiss/")]:
            self.assertEqual(getattr(op, method)(url).status_code, 403, url)
        res = self.api.post(f"/api/v1/followups/{f.id}/confirm/", {}, format="json")
        self.assertEqual(res.status_code, 200, res.content)
        body = res.json()
        self.assertTrue(body["booking"]["reference"].startswith("BK-"))
        self.assertIn("slot", body["availability"].lower())
        again = self.api.post(f"/api/v1/followups/{f.id}/confirm/", {}, format="json").json()
        self.assertTrue(again["already_confirmed"])
        self.assertEqual(again["booking"]["id"], body["booking"]["id"])
        listed = self.api.get("/api/v1/followups/?status=confirmed&search=Test").json()
        self.assertEqual(listed["count"], 1)

    def test_summary_math(self):
        self.finish(actual="4")
        self.finish(actual="6")
        self.finish(actual="10")
        first, second, third = FollowUp.objects.order_by("id")
        booking = followups.confirm_followup(first, self.manager)  # 4 acres reaped
        Booking.objects.filter(pk=booking.pk).update(status="in_progress")
        booking.refresh_from_db()
        services.complete_booking(booking, actual_quantity=D("4"))
        followups.confirm_followup(second, self.manager)  # confirmed but not completed -> not counted as done
        followups.dismiss_followup(third, self.manager, "")
        s = self.api.get("/api/v1/followups/summary/").json()
        self.assertEqual((s["total"], s["recommended"], s["confirmed"], s["dismissed"]), (3, 0, 2, 1))
        self.assertEqual((s["acres_harvested"], s["acres_residue_completed"], s["coverage_percent"]), (20.0, 4.0, 20.0))
