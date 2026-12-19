from datetime import timedelta
from decimal import Decimal as D

from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from bookings.models import Booking
from config.exceptions import BusinessError
from config.testing import make_farmer, make_fleet, make_services, make_users
from crm import services
from crm.models import BookingRequest, DistrictLandUnit, FarmField, FarmerGroup, GroupMembership, GroupRate
from equipment.models import Operator
from farmers.models import Farmer, LandUnit, Village


def tomorrow():
    return timezone.localdate() + timedelta(days=1)


class CrmBase(TestCase):
    def setUp(self):
        self.manager, self.op_user = make_users()
        self.api = APIClient()
        self.api.force_authenticate(self.manager)
        self.farmer = make_farmer()
        self.village = self.farmer.village
        self.acre = LandUnit.objects.get(code="acre")
        self.bigha = LandUnit.objects.create(code="bigha", name="Bigha", acres_per_unit=D("0.25"))
        self.svc = make_services()

    def field_payload(self, **extra):
        return {"farmer": self.farmer.id, "name": "North plot", "crop": "soybean", "original_area": "8",
                "original_unit": self.bigha.id, **extra}


class LandConversionTests(CrmBase):
    def test_field_converts_with_factor_snapshot_and_survives_factor_change(self):
        res = self.api.post("/api/v1/fields/", self.field_payload(), format="json")
        self.assertEqual(res.status_code, 201, res.content)
        body = res.json()
        self.assertEqual(D(str(body["declared_acres"])), D("2.00"))
        self.assertEqual(D(str(body["conversion_factor_used"])), D("0.25"))
        booking = services.booking_services.create_booking(
            farmer=self.farmer, service=self.svc["seed"], requested_date=tomorrow(), quantity=D("2"), field=FarmField.objects.get(pk=body["id"]))
        amount_before = booking.estimated_amount
        self.bigha.acres_per_unit = D("0.6")  # admin edits the global factor later
        self.bigha.save()
        field = FarmField.objects.get(pk=body["id"])
        booking.refresh_from_db()
        self.assertEqual(field.declared_acres, D("2.00"))
        self.assertEqual(field.conversion_factor_used, D("0.25000"))
        self.assertEqual(booking.estimated_amount, amount_before)
        self.assertEqual(booking.agreed_rate, D("900.00"))
        # re-saving unrelated data does not re-snapshot
        self.api.patch(f"/api/v1/fields/{field.id}/", {"crop": "wheat"}, format="json")
        field.refresh_from_db()
        self.assertEqual(field.declared_acres, D("2.00"))
        # changing the area DOES re-snapshot with the factor valid now
        self.api.patch(f"/api/v1/fields/{field.id}/", {"original_area": "10"}, format="json")
        field.refresh_from_db()
        self.assertEqual(field.declared_acres, D("6.00"))

    def test_district_override_wins_for_villages_in_that_district(self):
        self.village.district = "Dewas"
        self.village.save()
        DistrictLandUnit.objects.create(district="Dewas", unit=self.bigha, acres_per_unit=D("0.4"))
        body = self.api.post("/api/v1/fields/", self.field_payload(), format="json").json()
        self.assertEqual(D(str(body["declared_acres"])), D("3.20"))
        other_village = Village.objects.create(name="Mhow", district="Indore")
        body = self.api.post("/api/v1/fields/", self.field_payload(village=other_village.id, name="B"), format="json").json()
        self.assertEqual(D(str(body["declared_acres"])), D("2.00"))
        preview = self.api.get(f"/api/v1/fields/convert/?area=10&unit={self.bigha.id}&village={self.village.id}").json()
        self.assertEqual(D(str(preview["acres"])), D("4.00"))
        self.assertIn("Dewas", preview["source"])

    def test_invalid_area_rejected(self):
        res = self.api.post("/api/v1/fields/", self.field_payload(original_area="0"), format="json")
        self.assertEqual(res.status_code, 400)

    def test_crop_history_endpoint(self):
        fid = self.api.post("/api/v1/fields/", self.field_payload(), format="json").json()["id"]
        res = self.api.post("/api/v1/crop-records/", {"field": fid, "crop": "wheat", "season": "rabi", "year": 2025}, format="json")
        self.assertEqual(res.status_code, 201)
        dup = self.api.post("/api/v1/crop-records/", {"field": fid, "crop": "gram", "season": "rabi", "year": 2025}, format="json")
        self.assertEqual(dup.status_code, 400)
        self.assertEqual(len(self.api.get(f"/api/v1/fields/{fid}/").json()["crop_history"]), 1)


class RequestTests(CrmBase):
    def test_missed_call_without_farmer_is_first_class(self):
        res = self.api.post("/api/v1/requests/", {"source": "missed_call", "phone": "+91 98765-11111"}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        body = res.json()
        self.assertIsNone(body["farmer"])
        self.assertEqual(body["phone"], "9876511111")
        self.assertEqual(body["status"], "new")
        self.assertEqual(body["events"][0]["kind"], "created")
        counts = self.api.get("/api/v1/requests/counts/").json()
        self.assertEqual(counts["open_missed_calls"], 1)

    def test_request_needs_a_way_to_call_back(self):
        res = self.api.post("/api/v1/requests/", {"source": "phone_call", "notes": "tractor"}, format="json")
        self.assertEqual(res.status_code, 400)

    def test_known_phone_links_farmer(self):
        res = self.api.post("/api/v1/requests/", {"source": "phone_call", "phone": self.farmer.phone}, format="json").json()
        self.assertEqual(res["farmer"], self.farmer.id)
        self.assertEqual(res["village"], self.village.id)

    def test_convert_is_once_only_and_links_existing_farmer(self):
        req = self.api.post("/api/v1/requests/", {
            "source": "whatsapp", "phone": self.farmer.phone, "service": self.svc["seed"].id, "quantity": "4",
            "quantity_unit": "acre", "required_date": str(tomorrow())}, format="json").json()
        first = self.api.post(f"/api/v1/requests/{req['id']}/convert/", {}, format="json")
        self.assertEqual(first.status_code, 201, first.content)
        booking = Booking.objects.get()
        self.assertEqual(booking.farmer_id, self.farmer.id)
        self.assertEqual(booking.estimated_amount, D("3600.00"))
        second = self.api.post(f"/api/v1/requests/{req['id']}/convert/", {}, format="json")
        self.assertEqual(second.status_code, 409)
        self.assertEqual(second.json()["error"]["code"], "already_converted")
        self.assertEqual(Booking.objects.count(), 1)
        self.assertEqual(self.api.post(f"/api/v1/requests/{req['id']}/set-status/", {"status": "closed"}, format="json").status_code, 409)

    def test_convert_unknown_caller_creates_farmer_and_converts_bigha(self):
        req = self.api.post("/api/v1/requests/", {
            "source": "phone_call", "caller_name": "New Caller", "phone": "9000011111", "village": self.village.id,
            "service": self.svc["seed"].id, "quantity": "8", "quantity_unit": "bigha", "required_date": str(tomorrow())}, format="json").json()
        self.api.post(f"/api/v1/requests/{req['id']}/convert/", {}, format="json")
        farmer = Farmer.objects.get(phone="9000011111")
        booking = Booking.objects.get(farmer=farmer)
        self.assertEqual(booking.quantity, D("2.00"))  # 8 bigha x 0.25
        self.assertEqual(BookingRequest.objects.get(pk=req["id"]).farmer_id, farmer.id)

    def test_convert_missed_call_needs_details(self):
        req = self.api.post("/api/v1/requests/", {"source": "missed_call", "phone": "9000022222"}, format="json").json()
        res = self.api.post(f"/api/v1/requests/{req['id']}/convert/", {}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(Booking.objects.count(), 0)

    def test_status_history(self):
        req = self.api.post("/api/v1/requests/", {"source": "walk_in", "caller_name": "Ram"}, format="json").json()
        res = self.api.post(f"/api/v1/requests/{req['id']}/set-status/", {"status": "follow_up", "note": "call tomorrow"}, format="json").json()
        self.assertEqual([e["kind"] for e in res["events"]], ["created", "status"])
        self.assertEqual(self.api.post(f"/api/v1/requests/{req['id']}/set-status/", {"status": "converted"}, format="json").status_code, 400)


class GroupTests(CrmBase):
    def setUp(self):
        super().setUp()
        self.f2 = make_farmer(phone="9876500002", name="Second")
        self.f3 = make_farmer(phone="9876500003", name="Third")
        self.group = FarmerGroup.objects.create(name="Sanwer FPO", village=self.village, representative=self.farmer)
        for f in (self.farmer, self.f2, self.f3):
            GroupMembership.objects.create(group=self.group, farmer=f)

    def test_group_booking_snapshots_agreed_rate(self):
        GroupRate.objects.create(group=self.group, service=self.svc["seed"], unit_price=D("800"), valid_from=timezone.localdate())
        res = self.api.post(f"/api/v1/farmer-groups/{self.group.id}/book/", {
            "service": self.svc["seed"].id, "requested_date": str(tomorrow()),
            "items": [{"farmer": self.farmer.id, "quantity": "2"}, {"farmer": self.f2.id, "quantity": "3"}]}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(Booking.objects.count(), 2)
        self.assertTrue(all(b.agreed_rate == D("800.00") for b in Booking.objects.all()))
        # later change of the group rate or the standard price must not touch them
        GroupRate.objects.update(unit_price=D("500"))
        self.svc["seed"].unit_price = D("1200")
        self.svc["seed"].save()
        self.assertEqual(sorted(b.estimated_amount for b in Booking.objects.all()), [D("1600.00"), D("2400.00")])
        self.assertEqual(Booking.objects.get(farmer=self.f2).agreed_rate, D("800.00"))

    def test_no_rate_falls_back_to_standard_price_and_rate_window_respected(self):
        GroupRate.objects.create(group=self.group, service=self.svc["seed"], unit_price=D("800"),
                                 valid_from=tomorrow() + timedelta(days=30))
        self.api.post(f"/api/v1/farmer-groups/{self.group.id}/book/", {
            "service": self.svc["seed"].id, "requested_date": str(tomorrow()),
            "items": [{"farmer": self.farmer.id, "quantity": "2"}]}, format="json")
        self.assertEqual(Booking.objects.get().agreed_rate, D("900.00"))

    def test_non_member_rejected_atomically(self):
        outsider = make_farmer(phone="9876500009", name="Outsider")
        res = self.api.post(f"/api/v1/farmer-groups/{self.group.id}/book/", {
            "service": self.svc["seed"].id, "requested_date": str(tomorrow()),
            "items": [{"farmer": self.farmer.id, "quantity": "2"}, {"farmer": outsider.id, "quantity": "1"}]}, format="json")
        self.assertEqual(res.status_code, 400)
        self.assertEqual(Booking.objects.count(), 0)

    def test_group_request_converts_via_group_service(self):
        GroupRate.objects.create(group=self.group, service=self.svc["seed"], unit_price=D("850"), valid_from=timezone.localdate())
        req = self.api.post("/api/v1/requests/", {
            "source": "farmer_group", "caller_name": "Rep", "group": self.group.id, "service": self.svc["seed"].id,
            "required_date": str(tomorrow()),
            "group_items": [{"farmer": self.farmer.id, "quantity": "2"}, {"farmer": self.f3.id, "quantity": "1"}]}, format="json")
        self.assertEqual(req.status_code, 201, req.content)
        res = self.api.post(f"/api/v1/requests/{req.json()['id']}/convert/", {}, format="json")
        self.assertEqual(res.status_code, 201, res.content)
        self.assertEqual(Booking.objects.filter(agreed_rate=D("850")).count(), 2)
        self.assertEqual(len(BookingRequest.objects.get().converted_booking_ids), 2)
        self.assertEqual(self.api.post(f"/api/v1/requests/{req.json()['id']}/convert/", {}, format="json").status_code, 409)


class MessageAndProfileTests(CrmBase):
    def test_messages_render_from_booking_in_both_languages(self):
        b = services.booking_services.create_booking(farmer=self.farmer, service=self.svc["seed"], requested_date=tomorrow(), quantity=D("2"))
        en = self.api.get(f"/api/v1/bookings/{b.id}/confirmation-message/?lang=en").json()
        hi = self.api.get(f"/api/v1/bookings/{b.id}/confirmation-message/?lang=hi").json()
        for body in (en, hi):
            self.assertIn(b.reference, body["text"])
            self.assertIn(self.farmer.name, body["text"])
            self.assertIn("₹1,800", body["text"])
            self.assertFalse(body["sent"])
            self.assertEqual(body["label"], "Draft - not sent")
            self.assertTrue(body["whatsapp_url"].startswith(f"https://wa.me/91{self.farmer.phone}?text="))
        self.assertIn("बुकिंग", hi["text"])
        self.assertIn("Estimated cost", en["text"])
        self.assertIn(self.svc["seed"].name, en["text"])

    def test_profile_aggregates_real_rows(self):
        self.api.post("/api/v1/fields/", self.field_payload(), format="json")
        b = services.booking_services.create_booking(farmer=self.farmer, service=self.svc["tools"], requested_date=tomorrow(), quantity=D("1"))
        self.api.post("/api/v1/requests/", {"source": "phone_call", "phone": self.farmer.phone}, format="json")
        p = self.api.get(f"/api/v1/farmers/{self.farmer.id}/profile/").json()
        self.assertEqual(p["totals"]["fields"], 1)
        self.assertEqual(p["bookings"][0]["reference"], b.reference)
        self.assertEqual(p["dues"]["outstanding"], 0)
        kinds = {t["type"] for t in p["timeline"]}
        self.assertTrue({"booking", "request", "field"} <= kinds)


class PermissionTests(CrmBase):
    def test_operator_cannot_see_requests_groups_profile_or_messages(self):
        op = APIClient()
        op.force_authenticate(self.op_user)
        b = services.booking_services.create_booking(farmer=self.farmer, service=self.svc["tools"], requested_date=tomorrow(), quantity=D("1"))
        for url in ("/api/v1/requests/", "/api/v1/requests/counts/", "/api/v1/farmer-groups/", "/api/v1/district-land-units/",
                    f"/api/v1/farmers/{self.farmer.id}/profile/", f"/api/v1/bookings/{b.id}/confirmation-message/"):
            self.assertEqual(op.get(url).status_code, 403, url)
        self.assertEqual(op.post("/api/v1/requests/", {"phone": "9876500001"}, format="json").status_code, 403)

    def test_operator_sees_only_fields_of_assigned_jobs_and_cannot_write(self):
        from scheduling.models import Reservation
        fleet = make_fleet()
        profile = fleet["operator"]
        profile.user = self.op_user
        profile.save()
        mine = FarmField.objects.create(farmer=self.farmer, name="Mine", village=self.village, original_area=1,
                                        original_unit=self.acre, conversion_factor_used=1, declared_acres=1)
        FarmField.objects.create(farmer=self.farmer, name="Other", village=self.village, original_area=1,
                                 original_unit=self.acre, conversion_factor_used=1, declared_acres=1)
        b = services.booking_services.create_booking(farmer=self.farmer, service=self.svc["seed"], requested_date=tomorrow(), quantity=D("1"), field=mine)
        start = timezone.now() + timedelta(days=1)
        Reservation.objects.create(booking=b, operator=profile, start=start, end=start + timedelta(hours=1))
        op = APIClient()
        op.force_authenticate(self.op_user)
        names = [f["name"] for f in op.get("/api/v1/fields/").json()["results"]]
        self.assertEqual(names, ["Mine"])
        self.assertEqual(op.post("/api/v1/fields/", self.field_payload(), format="json").status_code, 403)
