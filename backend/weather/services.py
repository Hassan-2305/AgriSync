"""
Weather intelligence for villages (Open-Meteo, free, no API key).

Honesty rules baked in:
  * A forecast alone NEVER marks fields ready. A manager must confirm actual field conditions (FieldReadiness).
  * Rainfall thresholds are configurable business rules (WeatherRule), not universal agronomic advice.
  * If Open-Meteo is unreachable we serve the last good cache flagged STALE (never crash, never invent numbers).
  * Simulations (WeatherSimulation) are demo overrides and are always labelled source='simulated'.
"""
import datetime as dt
import logging
from concurrent.futures import ThreadPoolExecutor

import requests
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from bookings.models import Booking
from weather.models import FieldReadiness, VillageWeather, WeatherRule, WeatherSetting, WeatherSimulation

log = logging.getLogger(__name__)

FORECAST_URL = "https://api.open-meteo.com/v1/forecast"
HTTP_TIMEOUT = (4, 8)  # connect, read seconds
DEFAULT_CROP = "soybean"

STATUS_LABELS = {
    "waiting_for_threshold": "Waiting for rainfall threshold",
    "potential_sowing_window": "Potential sowing window",
    "field_readiness_confirmation_required": "Field condition confirmation required",
    "weather_scheduling_risk": "Weather scheduling risk",
    "ready_for_dispatch": "Ready for dispatch",
}


class WeatherUnavailable(Exception):
    pass


# --------------------------------------------------------------------------------------- fetching / cache
def fetch_open_meteo(lat, lon, past_days=7, forecast_days=7):
    """One Open-Meteo call -> parsed dict. Raises WeatherUnavailable on any network/format problem."""
    params = {
        "latitude": float(lat), "longitude": float(lon), "timezone": "Asia/Kolkata",
        "daily": "precipitation_sum,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
        "current": "temperature_2m,precipitation", "past_days": min(max(int(past_days), 0), 92),
        "forecast_days": min(max(int(forecast_days), 1), 16),
    }
    try:
        resp = requests.get(FORECAST_URL, params=params, timeout=HTTP_TIMEOUT)
        resp.raise_for_status()
        body = resp.json()
        d = body["daily"]
        today = timezone.localdate().isoformat()
        rows = []
        for i, day in enumerate(d["time"]):
            def pick(key, i=i):
                arr = d.get(key) or []
                return arr[i] if i < len(arr) else None
            rows.append({"date": day, "precip_mm": pick("precipitation_sum"), "tmax": pick("temperature_2m_max"),
                         "tmin": pick("temperature_2m_min"), "pop": pick("precipitation_probability_max"),
                         "kind": "past" if day < today else ("today" if day == today else "forecast")})
        cur = body.get("current") or {}
        return {"daily": rows, "current_temp_c": cur.get("temperature_2m"), "current_precip_mm": cur.get("precipitation")}
    except (requests.RequestException, ValueError, KeyError, TypeError) as exc:
        raise WeatherUnavailable(str(exc)[:240]) from exc


def _window_needs():
    days = list(WeatherRule.objects.filter(is_active=True).values_list("accumulation_days", flat=True))
    return max(days + [7]) + 1


def _is_fresh(vw, setting):
    return vw is not None and (timezone.now() - vw.fetched_at).total_seconds() < setting.cache_ttl_minutes * 60


def _store(village, parsed=None, error=None, existing=None):
    if parsed is not None:
        vw, _ = VillageWeather.objects.update_or_create(village=village, defaults={
            "fetched_at": timezone.now(), "daily": parsed["daily"], "current_temp_c": parsed["current_temp_c"],
            "current_precip_mm": parsed["current_precip_mm"], "source": "live", "last_error": ""})
        return vw
    if existing is not None:
        existing.source, existing.last_error = "stale", (error or "")[:250]
        existing.save(update_fields=["source", "last_error"])
    return existing


def refresh_villages(villages, force=False):
    """Make sure each village has fresh-enough weather. Network calls run in threads; DB writes stay on this thread."""
    setting = WeatherSetting.get()
    cached = {vw.village_id: vw for vw in VillageWeather.objects.filter(village__in=villages)}
    todo = [v for v in villages if v.latitude is not None and v.longitude is not None
            and (force or not _is_fresh(cached.get(v.id), setting))]
    if not todo:
        return
    past = _window_needs()

    def job(v):
        try:
            return v, fetch_open_meteo(v.latitude, v.longitude, past, setting.forecast_days), None
        except WeatherUnavailable as exc:
            return v, None, str(exc)

    with ThreadPoolExecutor(max_workers=min(5, len(todo))) as pool:
        results = list(pool.map(job, todo))
    for v, parsed, err in results:
        _store(v, parsed, err, cached.get(v.id))
        if err:
            log.warning("Open-Meteo fetch failed for %s: %s", v.name, err)


def get_village_weather(village, allow_fetch=True, force=False):
    """-> dict(available, source live|stale|simulated|unavailable, fetched_at, daily, current_*, error, simulated, simulation)."""
    if allow_fetch:
        refresh_villages([village], force=force)
    vw = VillageWeather.objects.filter(village=village).first()
    sim = WeatherSimulation.objects.filter(village=village, is_active=True).first()
    if vw is None:
        if village.latitude is None:
            err = "This village has no latitude/longitude yet, so weather cannot be looked up."
        else:
            err = "Weather service not reachable and no earlier data is stored."
        out = {"available": False, "source": "unavailable", "fetched_at": None, "daily": [], "current_temp_c": None,
               "current_precip_mm": None, "error": err}
    else:
        out = {"available": True, "source": vw.source, "fetched_at": vw.fetched_at, "daily": list(vw.daily),
               "current_temp_c": vw.current_temp_c, "current_precip_mm": vw.current_precip_mm, "error": vw.last_error or None}
    out["simulated"] = bool(sim)
    out["simulation"] = sim
    return out


# --------------------------------------------------------------------------------------- rules / status
def get_rule(crop=None):
    qs = WeatherRule.objects.filter(is_active=True)
    rule = qs.filter(crop__iexact=crop or DEFAULT_CROP).first()
    return rule or (None if crop else qs.first())


def _d(v):
    return v if isinstance(v, dt.date) else dt.date.fromisoformat(str(v))


def accumulated_mm(daily, days, today=None):
    today = today or timezone.localdate()
    start = today - dt.timedelta(days=days - 1)
    return round(sum((r["precip_mm"] or 0) for r in daily if start <= _d(r["date"]) <= today), 1)


def _forecast_rows(daily, today=None):
    today = today or timezone.localdate()
    return [r for r in daily if _d(r["date"]) > today]


def heavy_dates(weather, setting):
    """{date: mm} of days with heavy forecast rain (today onward), including simulated heavy days."""
    today = timezone.localdate()
    out = {}
    for r in weather["daily"]:
        d = _d(r["date"])
        if d >= today and (r["precip_mm"] or 0) >= float(setting.heavy_rain_mm):
            out[d] = r["precip_mm"]
    sim = weather.get("simulation")
    if sim:
        mm = float(sim.heavy_rain_mm or setting.heavy_rain_mm)
        for s in sim.heavy_rain_dates or []:
            try:
                out[_d(s)] = max(mm, out.get(_d(s), 0))
            except ValueError:
                continue
    return out


def latest_readiness(village, setting=None):
    setting = setting or WeatherSetting.get()
    rec = FieldReadiness.objects.filter(village=village).select_related("confirmed_by", "field").first()
    if rec is None:
        return None
    age_ok = rec.confirmed_at >= timezone.now() - dt.timedelta(days=setting.readiness_valid_days)
    return {"id": rec.id, "status": rec.status, "crop": rec.crop, "notes": rec.notes, "valid": age_ok,
            "confirmed_at": rec.confirmed_at, "confirmed_by": getattr(rec.confirmed_by, "username", None),
            "field_id": rec.field_id, "field_name": rec.field.name if rec.field_id else None,
            "valid_until": rec.confirmed_at + dt.timedelta(days=setting.readiness_valid_days)}


def _village_q(village_id):
    return Q(field__village_id=village_id) | Q(field__isnull=True, farmer__village_id=village_id)


def open_demand(village_id):
    qs = Booking.objects.filter(_village_q(village_id))
    return {"pending": qs.filter(status=Booking.Status.PENDING).count(),
            "scheduled": qs.filter(status=Booking.Status.SCHEDULED).count()}


def village_status(village, rule=None, weather=None, setting=None):
    setting = setting or WeatherSetting.get()
    rule = rule if rule is not None else get_rule()
    weather = weather or get_village_weather(village, allow_fetch=False)
    days = rule.accumulation_days if rule else 7
    threshold = float(rule.rainfall_threshold_mm) if rule else 100.0
    today = timezone.localdate()
    daily = weather["daily"]
    acc = accumulated_mm(daily, days, today)
    sim = weather.get("simulation")
    if sim and sim.accumulated_mm is not None:
        acc = float(sim.accumulated_mm)
    fc = _forecast_rows(daily, today)
    next3 = round(sum((r["precip_mm"] or 0) for r in fc[:3]), 1)
    next7 = round(sum((r["precip_mm"] or 0) for r in fc[:7]), 1)
    heavy = heavy_dates(weather, setting)
    heavy_soon = sorted(d for d in heavy if d <= today + dt.timedelta(days=3))
    readiness = latest_readiness(village, setting)
    demand = open_demand(village.id)
    met = acc >= threshold

    if (met or demand["scheduled"]) and heavy_soon:
        status = "weather_scheduling_risk"
        why = f"Heavy rain (about {heavy[heavy_soon[0]]:.0f} mm) is forecast on {heavy_soon[0]:%d %b}. Review jobs before dispatching machines."
    elif not met:
        status = "waiting_for_threshold"
        why = f"{acc:.0f} of {threshold:.0f} mm rainfall in the last {days} days."
    elif readiness and readiness["valid"] and readiness["status"] == "ready":
        status = "ready_for_dispatch"
        why = f"Manager confirmed fields ready on {readiness['confirmed_at']:%d %b}. Dispatch is open."
    elif readiness and readiness["valid"] and readiness["status"] == "not_ready":
        status = "field_readiness_confirmation_required"
        why = "Manager marked fields not ready. Re-check ground conditions before dispatch."
    elif demand["pending"] or demand["scheduled"]:
        status = "field_readiness_confirmation_required"
        why = "Rainfall threshold reached and jobs are waiting. A manager must confirm actual field conditions; a forecast alone cannot."
    else:
        status = "potential_sowing_window"
        why = "Rainfall threshold reached. This is only a potential window: confirm actual field conditions before dispatch."

    risks = []
    if heavy_soon:
        risks.append({"key": "heavy_rain", "label": f"Heavy rain {heavy_soon[0]:%d %b}", "tone": "danger"})
    elif next3 >= 15:
        risks.append({"key": "wet_spell", "label": f"{next3:.0f} mm due in 3 days", "tone": "warning"})
    if weather["source"] == "stale":
        risks.append({"key": "stale", "label": "Stale data", "tone": "warning"})
    if not weather["available"]:
        risks.append({"key": "no_data", "label": "No weather data", "tone": "neutral"})
    if weather.get("simulated"):
        risks.append({"key": "simulated", "label": "SIMULATED", "tone": "info"})
    source = "simulated" if weather.get("simulated") else weather["source"]
    return {
        "village": {"id": village.id, "name": village.name, "district": village.district,
                    "latitude": float(village.latitude) if village.latitude is not None else None,
                    "longitude": float(village.longitude) if village.longitude is not None else None},
        "available": weather["available"], "source": source, "data_source": weather["source"],
        "fetched_at": weather["fetched_at"], "error": weather["error"], "simulated": bool(weather.get("simulated")),
        "simulation": ({"id": sim.id, "label": sim.label, "accumulated_mm": float(sim.accumulated_mm) if sim.accumulated_mm is not None else None,
                        "heavy_rain_dates": sim.heavy_rain_dates} if sim else None),
        "current": {"temp_c": weather["current_temp_c"], "precip_mm": weather["current_precip_mm"]},
        "rule": ({"id": rule.id, "crop": rule.crop, "accumulation_days": rule.accumulation_days,
                  "threshold_mm": threshold} if rule else {"id": None, "crop": None, "accumulation_days": days, "threshold_mm": threshold}),
        "accumulated_mm": acc, "threshold_mm": threshold, "progress_pct": round(min(acc / threshold * 100, 100), 1) if threshold else 0,
        "threshold_met": met, "forecast_next3_mm": next3, "forecast_next7_mm": next7,
        "heavy_rain_dates": [d.isoformat() for d in sorted(heavy)], "daily": daily,
        "risks": risks, "readiness": readiness, "demand": demand,
        "sowing_status": status, "sowing_status_label": STATUS_LABELS[status], "sowing_status_reason": why,
        "note": "Rainfall thresholds are configurable business rules, not universal agricultural advice.",
    }


def board(crop=None, force=False):
    from farmers.models import Village
    villages = list(Village.objects.all())
    refresh_villages(villages, force=force)
    rule = get_rule(crop)
    setting = WeatherSetting.get()
    return [village_status(v, rule, get_village_weather(v, allow_fetch=False), setting) for v in villages]


# --------------------------------------------------------------------------------------- scheduler contract
def _restriction(village, date, setting, weather):
    """(restricted, reason) ignoring the on/off flag. Uses cached data only."""
    hv = heavy_dates(weather, setting)
    if date in hv:
        return True, f"Heavy rain (about {hv[date]:.0f} mm) is forecast in {village.name} on {date:%d %b}."
    return False, ""


def date_is_restricted(village_id, date):
    """
    CONTRACT (used by the scheduler): -> (restricted: bool, reason: str).
    (True, reason) only when restrictions are enabled AND (heavy rain forecast for `date` OR a manager has marked the
    village not ready). Otherwise (False, ''). Never raises: any weather problem means "not restricted".
    """
    try:
        setting = WeatherSetting.get()
        if not setting.restrictions_enabled:
            return False, ""
        from farmers.models import Village
        village = Village.objects.filter(pk=village_id).first()
        if village is None:
            return False, ""
        readiness = latest_readiness(village, setting)
        if readiness and readiness["valid"] and readiness["status"] == "not_ready":
            return True, f"A manager marked fields in {village.name} as not ready ({readiness['confirmed_at']:%d %b})."
        weather = get_village_weather(village, allow_fetch=True)
        return _restriction(village, date, setting, weather)
    except Exception:  # noqa: BLE001 - scheduling must never break because weather failed
        log.exception("date_is_restricted failed; treating as not restricted")
        return False, ""


def suggest_dry_dates(weather, setting, after, limit=3):
    hv = heavy_dates(weather, setting)
    out = []
    for r in weather["daily"]:
        d = _d(r["date"])
        if d > after and d >= timezone.localdate() and d not in hv:
            out.append({"date": d.isoformat(), "precip_mm": r["precip_mm"], "pop": r["pop"]})
        if len(out) >= limit:
            break
    return out


def affected_bookings(village_id=None):
    """Scheduled bookings that fall on heavy-rain days or in villages marked not ready. RECOMMENDATIONS ONLY."""
    from farmers.models import Village
    setting = WeatherSetting.get()
    qs = (Booking.objects.filter(status=Booking.Status.SCHEDULED, scheduled_start__isnull=False)
          .select_related("farmer__village", "field__village", "service").order_by("scheduled_start"))
    if village_id:
        qs = qs.filter(_village_q(village_id))
    cache = {}
    rows = []
    today = timezone.localdate()
    for b in qs:
        v = b.field.village if b.field_id else b.farmer.village
        if v.id not in cache:
            cache[v.id] = (get_village_weather(v, allow_fetch=False), latest_readiness(v, setting))
        weather, readiness = cache[v.id]
        day = timezone.localtime(b.scheduled_start).date()
        if day < today:
            continue
        reasons = []
        restricted, reason = _restriction(v, day, setting, weather)
        if restricted:
            reasons.append(reason)
        if readiness and readiness["valid"] and readiness["status"] == "not_ready":
            reasons.append(f"Fields in {v.name} were marked not ready on {readiness['confirmed_at']:%d %b}.")
        if not reasons:
            continue
        rows.append({
            "booking_id": b.id, "reference": b.reference, "farmer": b.farmer.name, "service": b.service.name,
            "village_id": v.id, "village": v.name, "scheduled_start": b.scheduled_start, "scheduled_date": day.isoformat(),
            "reasons": reasons, "simulated": bool(weather.get("simulated")), "weather_source": "simulated" if weather.get("simulated") else weather["source"],
            "suggested_dates": suggest_dry_dates(weather, setting, day),
            "recommendation": ("Consider rescheduling to one of the suggested dry days. A manager must approve any change; "
                               "nothing has been changed automatically."),
        })
    return rows


@transaction.atomic
def confirm_readiness(village, user, status, crop="", notes="", field=None):
    return FieldReadiness.objects.create(village=village, field=field, crop=crop or "", status=status,
                                         confirmed_by=user, notes=notes or "")
