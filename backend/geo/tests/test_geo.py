import math
from datetime import timedelta
from decimal import Decimal as D

from django.test import SimpleTestCase, TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from bookings.models import Booking
from config.testing import book, make_farmer, make_services, make_users
from crm.models import FarmField
from farmers.models import LandUnit
from geo import geometry as g
from geo import services


def rect(lon, lat, dlon, dlat):
    return {"type": "Polygon", "coordinates": [[[lon, lat], [lon + dlon, lat], [lon + dlon, lat + dlat], [lon, lat + dlat], [lon, lat]]]}


class GeometryTests(SimpleTestCase):
    def test_area_matches_spherical_rectangle(self):
        lon, lat, dlon, dlat = 75.85, 22.72, 0.001, 0.001
        poly = g.validate_polygon(rect(lon, lat, dlon, dlat))
        r = g.EARTH_RADIUS_M
        exact = r * r * math.radians(dlon) * (math.sin(math.radians(lat + dlat)) - math.sin(math.radians(lat)))
        got = g.polygon_area_m2(poly["coordinates"][0])
        self.assertAlmostEqual(got / exact, 1, delta=0.001)
        self.assertAlmostEqual(g.m2_to_acres(got), got / 4046.8564224, places=6)

    def test_one_acre_square(self):
        side = math.sqrt(g.M2_PER_ACRE)  # metres
        dlat = math.degrees(side / g.EARTH_RADIUS_M)
        dlon = math.degrees(side / (g.EARTH_RADIUS_M * math.cos(math.radians(22.72))))
        poly = g.validate_polygon(rect(75.85, 22.72, dlon, dlat))
        self.assertAlmostEqual(g.m2_to_acres(g.polygon_area_m2(poly["coordinates"][0])), 1.0, delta=0.01)

    def test_rejects_bad_polygons(self):
        bowtie = {"type": "Polygon", "coordinates": [[[75.85, 22.72], [75.851, 22.721], [75.851, 22.72], [75.85, 22.721], [75.85, 22.72]]]}
        cases = {
            "self-intersection": bowtie,
            "not closed": {"type": "Polygon", "coordinates": [[[75.85, 22.72], [75.851, 22.72], [75.851, 22.721], [75.85, 22.721]]]},
            "too few points": {"type": "Polygon", "coordinates": [[[75.85, 22.72], [75.851, 22.72], [75.85, 22.72]]]},
            "bad lat": rect(75.85, 95, 0.001, 0.001),
            "wrong type": {"type": "Point", "coordinates": [75, 22]},
            "tiny": rect(75.85, 22.72, 0.00001, 0.00001),
            "huge": rect(75.0, 22.0, 1.0, 1.0),
            "holes": {"type": "Polygon", "coordinates": rect(75.85, 22.72, 0.001, 0.001)["coordinates"] * 2},
            "non-numeric": {"type": "Polygon", "coordinates": [[["a", "b"], [1, 1], [1, 2], ["a", "b"]]]},
        }
        for name, geo in cases.items():
            with self.assertRaises(g.GeometryError, msg=name):
                g.validate_polygon(geo)
        with self.assertRaises(g.GeometryError):
            g.validate_polygon(None)

    def test_concave_polygon_is_valid_and_centroid_inside(self):
        l_shape = {"type": "Polygon", "coordinates": [[[75.85, 22.72], [75.852, 22.72], [75.852, 22.721], [75.851, 22.721],
                                                       [75.851, 22.722], [75.85, 22.722], [75.85, 22.72]]]}
        poly = g.validate_polygon(l_shape)
        lon, lat = g.centroid(poly)
        self.assertTrue(75.85 < lon < 75.852 and 22.72 < lat < 22.722)

    def test_travel_estimate_is_labelled_estimate(self):
        t = services.estimate_travel(22.7196, 75.8577, 22.7196, 75.9577)
        self.assertAlmostEqual(t["distance_km"], 10.28, delta=0.1)
        self.assertGreater(t["minutes"], 0)
        self.assertIn("estimate", t["method"])


class FieldGeoApiTests(TestCase):
    def setUp(self):
        self.manager, self.op_user = make_users()
        self.farmer = make_farmer()
        acre, _ = LandUnit.objects.get_or_create(code="acre", defaults=dict(name="Acre", acres_per_unit=D("1")))
        self.field = FarmField.objects.create(farmer=self.farmer, name="North plot", village=self.farmer.village, crop="soybean",
                                              original_area=D("2"), original_unit=acre, conversion_factor_used=D("1"), declared_acres=D("2"))
        self.mgr = APIClient(); self.mgr.force_authenticate(self.manager)
        self.op = APIClient(); self.op.force_authenticate(self.op_user)
        # ~1 acre square
        side = math.sqrt(g.M2_PER_ACRE)
        self.dlat = math.degrees(side / g.EARTH_RADIUS_M)
        self.dlon = math.degrees(side / (g.EARTH_RADIUS_M * math.cos(math.radians(22.72))))

    def put(self, client, geo):
        return client.put(f"/api/v1/geo/fields/{self.field.id}/", {"geometry": geo}, format="json")

    def test_save_geometry_computes_mapped_acres_and_flags_discrepancy(self):
        r = self.put(self.mgr, rect(75.85, 22.72, self.dlon, self.dlat))
        self.assertEqual(r.status_code, 200, r.content)
        body = r.json()
        self.assertAlmostEqual(body["mapped_acres"], 1.0, delta=0.02)
        cmp = body["area_comparison"]
        self.assertTrue(cmp["needs_review"])  # 1 vs 2 declared -> -50 %
        self.assertAlmostEqual(cmp["difference_pct"], -50, delta=1.5)
        self.assertIn("manager review", cmp["message"])
        self.assertNotRegex(cmp["message"].lower(), r"fraud|lie|cheat|false|wrong")
        self.assertIn("not a certified land survey", cmp["disclaimer"])
        self.field.refresh_from_db()
        self.assertIsNotNone(self.field.latitude)

    def test_within_threshold_is_not_flagged(self):
        self.field.declared_acres = D("1.05"); self.field.save()
        body = self.put(self.mgr, rect(75.85, 22.72, self.dlon, self.dlat)).json()
        self.assertFalse(body["area_comparison"]["needs_review"])

    def test_invalid_geometry_returns_400_and_keeps_old(self):
        r = self.put(self.mgr, {"type": "Polygon", "coordinates": [[[75, 22], [75.1, 22.1], [75.1, 22], [75, 22.1], [75, 22]]]})
        self.assertEqual(r.status_code, 400)
        self.assertEqual(r.json()["error"]["code"], "invalid_geometry")
        self.field.refresh_from_db()
        self.assertIsNone(self.field.geometry)

    def test_operator_cannot_write_but_can_read(self):
        self.assertEqual(self.put(self.op, rect(75.85, 22.72, self.dlon, self.dlat)).status_code, 403)
        self.assertEqual(self.op.get(f"/api/v1/geo/fields/{self.field.id}/").status_code, 200)
        self.assertEqual(APIClient().get("/api/v1/geo/map-overview/").status_code, 401)

    def test_actual_acres_from_completed_bookings(self):
        svc = make_services()
        b = book(self.farmer, svc["seed"], 3, field=self.field)
        Booking.objects.filter(pk=b.pk).update(status="completed", actual_quantity=D("2.5"))
        b2 = book(self.farmer, svc["rotavator"], 4, field=self.field)  # hour-billed: ignored
        Booking.objects.filter(pk=b2.pk).update(status="completed", actual_quantity=D("4"))
        body = self.mgr.get(f"/api/v1/geo/fields/{self.field.id}/").json()
        self.assertEqual(body["actual_acres"], 2.5)
        self.assertEqual(len(body["previous_jobs"]), 2)

    def test_map_overview_shape_and_no_live_gps_claim(self):
        svc = make_services()
        b = book(self.farmer, svc["seed"], 3, field=self.field)
        Booking.objects.filter(pk=b.pk).update(status="scheduled", scheduled_start=timezone.now() + timedelta(hours=3),
                                               scheduled_end=timezone.now() + timedelta(hours=5))
        v = self.farmer.village; v.latitude, v.longitude = D("22.9"), D("75.8"); v.save()
        self.put(self.mgr, rect(75.85, 22.72, self.dlon, self.dlat))
        body = self.mgr.get("/api/v1/geo/map-overview/").json()
        self.assertFalse(body["meta"]["live_gps"])
        self.assertIn("no live GPS", body["meta"]["notice"])
        self.assertEqual(len(body["jobs"]), 1)
        self.assertEqual(body["jobs"][0]["location_basis"], "scheduled_field")
        self.assertEqual(body["fields"][0]["id"], self.field.id)
        self.assertEqual(body["breakdowns"], [])  # degrades gracefully with no incidents
