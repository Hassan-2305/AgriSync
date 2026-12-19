from decimal import Decimal as D

from django.test import TestCase
from rest_framework.test import APIClient

from config.testing import make_farmer, make_users
from farmers.models import LandUnit, Village


class FarmerApiTests(TestCase):
    def setUp(self):
        self.manager, _ = make_users()
        self.client = APIClient()
        self.client.force_authenticate(self.manager)
        self.village = Village.objects.create(name="Mhow")
        self.acre = LandUnit.objects.create(code="acre", name="Acre", acres_per_unit=D("1"))
        self.bigha = LandUnit.objects.create(code="bigha", name="Bigha", acres_per_unit=D("0.25"))

    def payload(self, **extra):
        return {"name": "Ramesh Patel", "phone": "9811122233", "village": self.village.id, "land_area": "12",
                "land_unit": self.bigha.id, **extra}

    def test_create_farmer_converts_bigha_to_acres_with_configurable_factor(self):
        response = self.client.post("/api/v1/farmers/", self.payload(), format="json")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(D(str(response.json()["area_acres"])), D("3.00"))  # 12 bigha x 0.25
        self.bigha.acres_per_unit = D("0.6")  # a different district's bigha
        self.bigha.save()
        other = self.client.post("/api/v1/farmers/", self.payload(phone="9811122234"), format="json").json()
        self.assertEqual(D(str(other["area_acres"])), D("7.20"))

    def test_phone_must_be_valid_and_unique(self):
        self.assertEqual(self.client.post("/api/v1/farmers/", self.payload(phone="123"), format="json").status_code, 400)
        self.client.post("/api/v1/farmers/", self.payload(), format="json")
        self.assertEqual(self.client.post("/api/v1/farmers/", self.payload(), format="json").status_code, 400)

    def test_delete_only_deactivates_and_keeps_history(self):
        farmer = make_farmer()
        response = self.client.delete(f"/api/v1/farmers/{farmer.id}/")
        self.assertEqual(response.status_code, 200)
        farmer.refresh_from_db()
        self.assertFalse(farmer.is_active)

    def test_search_and_village_filter(self):
        make_farmer(phone="9000000001", name="Kailash Verma")
        self.assertEqual(self.client.get("/api/v1/farmers/?search=kailash").json()["count"], 1)
        self.assertEqual(self.client.get("/api/v1/farmers/?search=9000000001").json()["count"], 1)
        other_village = Village.objects.create(name="Depalpur")
        self.assertEqual(self.client.get(f"/api/v1/farmers/?village={other_village.id}").json()["count"], 0)
        self.assertEqual(self.client.get("/api/v1/farmers/?village=99999").status_code, 400)  # unknown village id
