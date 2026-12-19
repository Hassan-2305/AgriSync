# Geo + Weather (field mapping, rainfall intelligence)

Backend apps: `geo` (no models) and `weather`. Frontend: `FieldMapPage`, `WeatherPage`, `components/map/*`, `components/weather/*`, `services/geo.js`, `services/weather.js`. All demo data is synthetic.

## Field mapping (`/api/v1/geo/`)
- `GET geo/map-overview/?days=3` depot, villages (booking counts by status), fields, scheduled jobs (with machines/operators), breakdowns.
  Positions are the SCHEDULED field/village location or a breakdown's LAST REPORTED location. There is no live GPS and the UI says so.
  Breakdowns come from `fleet.BreakdownIncident` (lat/lon) and degrade to an empty list if the table is absent.
- `GET/PUT/DELETE geo/fields/<id>/` field detail (boundary, map vs recorded vs actual acres, previous/upcoming jobs); PUT saves a GeoJSON Polygon (managers only).
- `POST geo/validate-geometry/` checks a drawn polygon without saving.
- `geo/geometry.py` is pure Python: closed ring, >=4 points, lon/lat ranges, no self-intersection, no holes, 25 m2 .. 2500 acres, <=500 vertices. Area uses a local equirectangular projection (verified against the exact spherical rectangle formula to 0.1%). 1 acre = 4046.8564224 m2.
- Declared vs mapped: flagged for MANAGER REVIEW above `GEO_DISCREPANCY_THRESHOLD_PCT` (default 10). Wording is neutral (units like bigha vary; outlines are approximate). Everything is labelled "Map-derived estimate, not a certified land survey".
- `actual_acres` = sum of `actual_quantity` of completed acre-billed bookings on the field (repeat passes add up).
- `geo.services.estimate_travel()` straight-line / `TRAVEL_SPEED_KMPH`; an estimate, not road routing.
- UI: Leaflet + OpenStreetMap tiles with attribution, clustering, village/status filters, layer legend, side panel (desktop) or bottom sheet (mobile), `?field=<id>` focus, vertex editor `FieldBoundaryEditor` (click to add, drag, click gold dot to insert, double-click to delete, live acres with @turf/area, server validation). `FieldMiniMap` is reusable. Tile failure shows a notice.

## Weather (`/api/v1/weather/`)
- Open-Meteo forecast API (past_days + forecast_days in one call, 4s/8s timeouts, no key). Cache per village (`VillageWeather`, TTL `WeatherSetting.cache_ttl_minutes`, default 60). On failure the last good data is returned flagged STALE with its timestamp; with no data the village shows "No data". Never crashes.
- Models: `WeatherRule` (crop, accumulation_days, threshold_mm; soybean 100 mm / 7 d seeded, editable; not agronomic advice), `WeatherSetting` (restrictions on/off, heavy-rain mm, confirmation validity), `VillageWeather`, `FieldReadiness` (manager confirmation), `WeatherSimulation` (demo override, always SIMULATED).
- Sowing status per village: waiting_for_threshold, potential_sowing_window, field_readiness_confirmation_required, weather_scheduling_risk, ready_for_dispatch. A forecast or rainfall alone never yields ready_for_dispatch: a manager must POST `weather/readiness/` (valid N days).
- Endpoints: `board/`, `villages/<id>/`, `affected-bookings/`, `settings/`, `rules/`, `readiness/`, `simulations/`. Writes are manager-only.
- Scheduler contract: `weather.services.date_is_restricted(village_id, date) -> (bool, reason)`. Off by default; when enabled returns True for heavy-rain forecast days (or simulated ones) or a village a manager marked not ready. It never raises. `affected_bookings()` only recommends drier dates; nothing is rescheduled automatically.

## Seed / demo
`manage.py seed_weather [--simulate]`: rules, default setting, approximate village coordinates (only where empty). In the UI use Weather > Weather simulation (SIMULATED banner) to show 112 mm in a village, then "Confirm field conditions".

## Limitations
No live GPS. Villages need coordinates. Rainfall window includes today's partial value. Readiness is per village (field may be recorded). Fields can have only one outer ring. Tests mock all network.
