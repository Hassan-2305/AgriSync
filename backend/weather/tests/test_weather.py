import datetime as dt
from decimal import Decimal as D
from unittest import mock

import requests
from django.test import TestCase
from django.utils import timezone
from rest_framework.test import APIClient

from bookings.models import Booking
from config.testing import book, make_farmer, make_services, make_users
from weather import services
from weather.models import FieldReadiness, VillageWeather, WeatherRule, WeatherSetting, WeatherSimulation

TODAY = lambda: timezone.localdate()  # noqa: E731


def daily(past, future, today_mm=0):
    """past: list of mm for the previous days (oldest first), future: list of mm for the days after today."""
    t, rows = TODAY(), []
    for i, mm in enumerate(past):
        rows.append({"date": (t - dt.timedelta(days=len(past) - i)).isoformat(), "precip_mm": mm, "tmax": 30, "tmin": 22, "pop": 50, "kind": "past"})
    rows.append({"date": t.isoformat(), "precip_mm": today_mm, "tmax": 30, "tmin": 22, "pop": 50, "kind": "today"})
    for i, mm in enumerate(future, 1):
        rows.append({"date": (t + dt.timedelta(days=i)).isoformat(), "precip_mm": mm, "tmax": 30, "tmin": 22, "pop": 60, "kind": "forecast"})
    return {"daily": rows, "current_temp_c": 28.0, "current_precip_mm": 0.0}


class Base(TestCase):
    def setUp(self):
        self.manager, self.op_user = make_users()
        self.farmer = make_farmer()
        self.village = self.farmer.village
        self.village.latitude, self.village.longitude = D("22.97"), D("75.83")
        self.village.save()
        self.rule = WeatherRule.objects.create(crop="soybean", accumulation_days=7, rainfall_threshold_mm=100)
        self.mgr = APIClient(); self.mgr.force_authenticate(self.manager)
        self.op = APIClient(); self.op.force_authenticate(self.op_user)

    def status(self, data):
        with mock.patch("weather.services.fetch_open_meteo", return_value=data):
            w = services.get_village_weather(self.village, force=True)
        return services.village_status(self.village, self.rule, w)


class ThresholdEngineTests(Base):
    def test_below_threshold_waits(self):
        s = self.status(daily([10] * 6, [0] * 5, today_mm=5))
        self.assertEqual(s["accumulated_mm"], 65.0)
        self.assertEqual(s["sowing_status"], "waiting_for_threshold")
        self.assertEqual(s["progress_pct"], 65.0)

    def test_window_uses_configured_days_only(self):
        self.rule.accumulation_days = 3; self.rule.save()
        s = self.status(daily([50, 50, 50, 5, 5], [0], today_mm=5))  # last 3 days incl. today = 5+5+5
        self.assertEqual(s["accumulated_mm"], 15.0)

    def test_threshold_met_is_only_potential_until_manager_confirms(self):
        s = self.status(daily([20] * 6, [0] * 5, today_mm=0))
        self.assertEqual(s["accumulated_mm"], 120.0)
        self.assertEqual(s["sowing_status"], "potential_sowing_window")
        self.assertNotEqual(s["sowing_status"], "ready_for_dispatch")  # forecast alone NEVER ready

    def test_waiting_jobs_require_confirmation(self):
        book(self.farmer, make_services()["seed"], 2)
        s = self.status(daily([20] * 6, [0] * 5))
        self.assertEqual(s["sowing_status"], "field_readiness_confirmation_required")

    def test_confirmed_ready_then_dispatch_and_expiry(self):
        FieldReadiness.objects.create(village=self.village, status="ready", confirmed_by=self.manager)
        self.assertEqual(self.status(daily([20] * 6, [0] * 5))["sowing_status"], "ready_for_dispatch")
        FieldReadiness.objects.update(confirmed_at=timezone.now() - dt.timedelta(days=10))
        self.assertEqual(self.status(daily([20] * 6, [0] * 5))["sowing_status"], "potential_sowing_window")

    def test_heavy_rain_forecast_is_scheduling_risk_even_if_ready(self):
        FieldReadiness.objects.create(village=self.village, status="ready", confirmed_by=self.manager)
        s = self.status(daily([20] * 6, [0, 60, 0, 0, 0]))
        self.assertEqual(s["sowing_status"], "weather_scheduling_risk")
        self.assertTrue(s["heavy_rain_dates"])

    def test_simulation_overrides_and_is_labelled(self):
        WeatherSimulation.objects.create(village=self.village, accumulated_mm=112)
        s = self.status(daily([0] * 6, [0] * 5))
        self.assertEqual(s["accumulated_mm"], 112.0)
        self.assertEqual(s["source"], "simulated")
        self.assertTrue(s["simulated"])
        self.assertIn("SIMULATED", [r["label"] for r in s["risks"]])
        self.assertEqual(s["sowing_status"], "potential_sowing_window")


class CacheTests(Base):
    def test_stale_fallback_when_api_fails(self):
        with mock.patch("weather.services.fetch_open_meteo", return_value=daily([5] * 6, [0] * 5)) as m:
            services.get_village_weather(self.village)
            services.get_village_weather(self.village)  # fresh cache, no second call
            self.assertEqual(m.call_count, 1)
        with mock.patch("weather.services.fetch_open_meteo", side_effect=services.WeatherUnavailable("down")):
            w = services.get_village_weather(self.village, force=True)
        self.assertTrue(w["available"])
        self.assertEqual(w["source"], "stale")
        self.assertEqual(w["error"], "down")
        s = services.village_status(self.village, self.rule, w)
        self.assertEqual(s["source"], "stale")
        self.assertEqual(s["accumulated_mm"], 30.0)  # last good data still used

    def test_no_data_and_api_down_does_not_crash(self):
        with mock.patch("weather.services.fetch_open_meteo", side_effect=services.WeatherUnavailable("down")):
            w = services.get_village_weather(self.village)
        self.assertFalse(w["available"])
        s = services.village_status(self.village, self.rule, w)
        self.assertEqual(s["source"], "unavailable")
        with mock.patch("weather.services.fetch_open_meteo", side_effect=services.WeatherUnavailable("down")):
            r = self.mgr.get("/api/v1/weather/board/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["results"][0]["source"], "unavailable")

    def test_expired_ttl_refetches(self):
        with mock.patch("weather.services.fetch_open_meteo", return_value=daily([5] * 6, [0] * 5)) as m:
            services.get_village_weather(self.village)
            VillageWeather.objects.update(fetched_at=timezone.now() - dt.timedelta(hours=3))
            services.get_village_weather(self.village)
            self.assertEqual(m.call_count, 2)

    def test_fetch_wraps_network_errors(self):
        with mock.patch("weather.services.requests.get", side_effect=requests.ConnectionError("boom")):
            with self.assertRaises(services.WeatherUnavailable):
                services.fetch_open_meteo(22.9, 75.8)

    def test_fetch_parses_open_meteo_payload(self):
        t = TODAY()
        payload = {"daily": {"time": [(t - dt.timedelta(days=1)).isoformat(), t.isoformat(), (t + dt.timedelta(days=1)).isoformat()],
                             "precipitation_sum": [4.0, 1.0, 9.5], "temperature_2m_max": [31, 32, 30],
                             "temperature_2m_min": [22, 23, 21], "precipitation_probability_max": [10, 20, 80]},
                   "current": {"temperature_2m": 29.4, "precipitation": 0.0}}
        resp = mock.Mock(); resp.json.return_value = payload; resp.raise_for_status.return_value = None
        with mock.patch("weather.services.requests.get", return_value=resp) as g:
            out = services.fetch_open_meteo(22.9, 75.8)
        self.assertIn("timeout", g.call_args.kwargs)
        self.assertEqual([r["kind"] for r in out["daily"]], ["past", "today", "forecast"])
        self.assertEqual(out["current_temp_c"], 29.4)


class DateRestrictionContractTests(Base):
    def prime(self, future):
        with mock.patch("weather.services.fetch_open_meteo", return_value=daily([0] * 6, future)):
            services.get_village_weather(self.village, force=True)

    def test_contract_off_by_default(self):
        self.prime([0, 80, 0, 0, 0])
        day = TODAY() + dt.timedelta(days=2)
        self.assertEqual(services.date_is_restricted(self.village.id, day), (False, ""))

    def test_heavy_rain_day_restricted_when_enabled(self):
        self.prime([0, 80, 0, 0, 0])
        s = WeatherSetting.get(); s.restrictions_enabled = True; s.save()
        restricted, reason = services.date_is_restricted(self.village.id, TODAY() + dt.timedelta(days=2))
        self.assertIs(restricted, True)
        self.assertIn("Heavy rain", reason)
        self.assertEqual(services.date_is_restricted(self.village.id, TODAY() + dt.timedelta(days=3)), (False, ""))

    def test_manager_not_ready_restricts_any_date(self):
        self.prime([0] * 5)
        s = WeatherSetting.get(); s.restrictions_enabled = True; s.save()
        FieldReadiness.objects.create(village=self.village, status="not_ready", confirmed_by=self.manager)
        restricted, reason = services.date_is_restricted(self.village.id, TODAY() + dt.timedelta(days=1))
        self.assertTrue(restricted)
        self.assertIn("not ready", reason)

    def test_never_raises(self):
        s = WeatherSetting.get(); s.restrictions_enabled = True; s.save()
        self.assertEqual(services.date_is_restricted(999999, TODAY()), (False, ""))
        with mock.patch("weather.services.get_village_weather", side_effect=RuntimeError("x")):
            self.assertEqual(services.date_is_restricted(self.village.id, TODAY()), (False, ""))


class AffectedBookingsAndApiTests(Base):
    def test_affected_bookings_recommend_dry_days(self):
        b = book(self.farmer, make_services()["seed"], 2)
        start = timezone.now().replace(hour=9, minute=0) + dt.timedelta(days=2)
        Booking.objects.filter(pk=b.pk).update(status="scheduled", scheduled_start=start, scheduled_end=start + dt.timedelta(hours=2))
        with mock.patch("weather.services.fetch_open_meteo", return_value=daily([0] * 6, [0, 70, 0, 0, 0])):
            services.get_village_weather(self.village, force=True)
        rows = services.affected_bookings()
        self.assertEqual(len(rows), 1)
        self.assertIn("Heavy rain", rows[0]["reasons"][0])
        dates = [d["date"] for d in rows[0]["suggested_dates"]]
        self.assertTrue(dates and rows[0]["scheduled_date"] not in dates)
        self.assertIn("manager must approve", rows[0]["recommendation"])
        Booking.objects.get(pk=b.pk)  # unchanged: recommend only
        self.assertEqual(Booking.objects.get(pk=b.pk).status, "scheduled")

    def test_permissions(self):
        body = {"village": self.village.id, "status": "ready", "crop": "soybean"}
        self.assertEqual(self.op.post("/api/v1/weather/readiness/", body, format="json").status_code, 403)
        r = self.mgr.post("/api/v1/weather/readiness/", body, format="json")
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.json()["confirmed_by_name"], "mgr")
        self.assertEqual(self.op.get("/api/v1/weather/readiness/").status_code, 200)
        self.assertEqual(self.op.patch("/api/v1/weather/settings/", {"restrictions_enabled": True}, format="json").status_code, 403)
        self.assertEqual(self.op.post("/api/v1/weather/simulations/", {"village": self.village.id, "accumulated_mm": 100}, format="json").status_code, 403)
        self.assertEqual(self.op.patch(f"/api/v1/weather/rules/{self.rule.id}/", {"rainfall_threshold_mm": 5}, format="json").status_code, 403)
        self.assertEqual(APIClient().get("/api/v1/weather/board/").status_code, 401)

    def test_simulation_api_marks_simulated_and_validates(self):
        r = self.mgr.post("/api/v1/weather/simulations/", {"village": self.village.id}, format="json")
        self.assertEqual(r.status_code, 400)
        r = self.mgr.post("/api/v1/weather/simulations/", {"village": self.village.id, "accumulated_mm": 112}, format="json")
        self.assertEqual(r.status_code, 201)
        self.assertTrue(r.json()["simulated"])
        with mock.patch("weather.services.fetch_open_meteo", return_value=daily([0] * 6, [0] * 5)):
            board = self.mgr.get("/api/v1/weather/board/").json()
        self.assertTrue(board["any_simulated"])
        row = next(x for x in board["results"] if x["village"]["id"] == self.village.id)
        self.assertEqual(row["source"], "simulated")

    def test_rule_is_configurable(self):
        r = self.mgr.patch(f"/api/v1/weather/rules/{self.rule.id}/", {"rainfall_threshold_mm": 60, "accumulation_days": 5}, format="json")
        self.assertEqual(r.status_code, 200)
        self.rule.refresh_from_db()
        self.assertEqual((self.rule.rainfall_threshold_mm, self.rule.accumulation_days), (60, 5))
