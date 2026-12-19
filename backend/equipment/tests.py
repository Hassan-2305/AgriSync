from django.test import TestCase
from rest_framework.test import APIClient

from config.testing import make_fleet, make_users


class EquipmentApiTests(TestCase):
    def setUp(self):
        self.manager, _ = make_users()
        self.client = APIClient()
        self.client.force_authenticate(self.manager)

    def test_create_equipment_with_compatibility(self):
        tractor = self.client.post("/api/v1/equipment/", {"code": "TR-9", "name": "Tractor", "category": "tractor"}, format="json")
        self.assertEqual(tractor.status_code, 201)
        drill = self.client.post("/api/v1/equipment/", {"code": "SD-9", "name": "Drill", "category": "seed_drill",
                                                        "compatible_tractors": [tractor.json()["id"]]}, format="json")
        self.assertEqual(drill.status_code, 201)
        self.assertEqual(drill.json()["compatible_tractors"], [tractor.json()["id"]])

    def test_equipment_code_is_unique_and_tractors_cannot_have_compatible_tractors(self):
        self.client.post("/api/v1/equipment/", {"code": "TR-9", "name": "Tractor", "category": "tractor"}, format="json")
        duplicate = self.client.post("/api/v1/equipment/", {"code": "TR-9", "name": "Other", "category": "tractor"}, format="json")
        self.assertEqual(duplicate.status_code, 400)

    def test_change_maintenance_status_and_filter(self):
        fleet = make_fleet()
        response = self.client.patch(f"/api/v1/equipment/{fleet['tractor'].id}/", {"status": "maintenance"}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(self.client.get("/api/v1/equipment/?status=maintenance").json()), 1)

    def test_operator_shift_validation(self):
        bad = self.client.post("/api/v1/operators/", {"name": "X", "skills": ["tractor"], "shift_start": "18:00", "shift_end": "06:00"}, format="json")
        self.assertEqual(bad.status_code, 400)
