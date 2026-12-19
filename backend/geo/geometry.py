"""
Pure-Python field geometry (no shapely / GEOS).

Area uses the exact spherical-excess-free formula for lon/lat edges via a local equirectangular projection
(x = R * lon * cos(lat0), y = R * lat). For field-sized polygons (< a few km) this is accurate to well under 0.5 %.
Results are MAP-DERIVED ESTIMATES, not a certified land survey.
"""
import math

EARTH_RADIUS_M = 6371008.8
M2_PER_ACRE = 4046.8564224
M2_PER_HECTARE = 10000.0

MAX_VERTICES = 500
MIN_AREA_M2 = 25.0              # smaller than a parking space: almost certainly a mis-click
MAX_AREA_ACRES = 2500.0         # ~1000 ha: far beyond any single field of this business

DISCLAIMER = "Map-derived estimate, not a certified land survey."


class GeometryError(ValueError):
    """Raised with a plain-English message that is safe to show to the user."""


def _point(p):
    if not isinstance(p, (list, tuple)) or len(p) < 2:
        raise GeometryError("Each boundary point must be a [longitude, latitude] pair.")
    try:
        lon, lat = float(p[0]), float(p[1])
    except (TypeError, ValueError):
        raise GeometryError("Boundary coordinates must be numbers.")
    if not (math.isfinite(lon) and math.isfinite(lat)):
        raise GeometryError("Boundary coordinates must be finite numbers.")
    if not (-180 <= lon <= 180) or not (-90 <= lat <= 90):
        raise GeometryError("A boundary point is outside valid longitude (-180..180) / latitude (-90..90) ranges.")
    return (lon, lat)


def _project(ring):
    lat0 = math.radians(sum(p[1] for p in ring) / len(ring))
    k = math.cos(lat0)
    return [(math.radians(lon) * k * EARTH_RADIUS_M, math.radians(lat) * EARTH_RADIUS_M) for lon, lat in ring]


def _orient(a, b, c):
    v = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    return 0 if abs(v) < 1e-9 else (1 if v > 0 else -1)


def _on_segment(a, b, c):
    return min(a[0], b[0]) - 1e-9 <= c[0] <= max(a[0], b[0]) + 1e-9 and min(a[1], b[1]) - 1e-9 <= c[1] <= max(a[1], b[1]) + 1e-9


def segments_intersect(p1, p2, p3, p4):
    o1, o2, o3, o4 = _orient(p1, p2, p3), _orient(p1, p2, p4), _orient(p3, p4, p1), _orient(p3, p4, p2)
    if o1 != o2 and o3 != o4:
        return True
    return ((o1 == 0 and _on_segment(p1, p2, p3)) or (o2 == 0 and _on_segment(p1, p2, p4))
            or (o3 == 0 and _on_segment(p3, p4, p1)) or (o4 == 0 and _on_segment(p3, p4, p2)))


def has_self_intersection(ring):
    """ring: closed list of points (first == last). O(n^2), fine for n <= 500."""
    pts = _project(ring[:-1])
    n = len(pts)
    for i in range(n):
        a1, a2 = pts[i], pts[(i + 1) % n]
        for j in range(i + 1, n):
            if j == i or (j + 1) % n == i or j == (i + 1) % n:
                continue  # adjacent edges share a vertex by design
            if segments_intersect(a1, a2, pts[j], pts[(j + 1) % n]):
                return True
    return False


def polygon_area_m2(ring):
    """Planar shoelace area (m2) of a closed lon/lat ring on a local projection."""
    pts = _project(ring)
    s = 0.0
    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
        s += x1 * y2 - x2 * y1
    return abs(s) / 2.0


def m2_to_acres(m2):
    return m2 / M2_PER_ACRE


def m2_to_hectares(m2):
    return m2 / M2_PER_HECTARE


def validate_polygon(geojson):
    """Return a normalised GeoJSON Polygon dict or raise GeometryError. Accepts a Feature wrapping a Polygon."""
    if not isinstance(geojson, dict):
        raise GeometryError("Boundary must be a GeoJSON Polygon object.")
    if geojson.get("type") == "Feature":
        geojson = geojson.get("geometry") or {}
    if geojson.get("type") != "Polygon":
        raise GeometryError("Boundary must be a GeoJSON Polygon.")
    rings = geojson.get("coordinates")
    if not isinstance(rings, list) or not rings:
        raise GeometryError("Polygon has no coordinates.")
    if len(rings) != 1:
        raise GeometryError("Only a single outer boundary is supported (no holes or multiple rings).")
    ring = rings[0]
    if not isinstance(ring, list):
        raise GeometryError("Polygon ring must be a list of points.")
    if len(ring) < 4:
        raise GeometryError("A boundary needs at least 3 distinct corners (4 points including the closing point).")
    if len(ring) > MAX_VERTICES:
        raise GeometryError(f"Boundary has too many points (max {MAX_VERTICES}).")
    pts = [_point(p) for p in ring]
    if pts[0] != pts[-1]:
        raise GeometryError("Polygon ring must be closed: the last point must equal the first.")
    for a, b in zip(pts, pts[1:]):
        if a == b:
            raise GeometryError("Boundary has two identical consecutive points.")
    if len({p for p in pts[:-1]}) < 3:
        raise GeometryError("A boundary needs at least 3 distinct corners.")
    if has_self_intersection(pts):
        raise GeometryError("Boundary lines cross each other. Redraw the outline without crossing lines.")
    m2 = polygon_area_m2(pts)
    if m2 < MIN_AREA_M2:
        raise GeometryError("Boundary is too small to be a field (under 25 square metres).")
    if m2_to_acres(m2) > MAX_AREA_ACRES:
        raise GeometryError(f"Boundary is unrealistically large (over {int(MAX_AREA_ACRES)} acres). Check the points.")
    return {"type": "Polygon", "coordinates": [[[round(lon, 7), round(lat, 7)] for lon, lat in pts]]}


def centroid(geojson):
    """Area-weighted centroid (lon, lat) of a validated polygon; falls back to vertex mean for degenerate area."""
    ring = [tuple(p[:2]) for p in geojson["coordinates"][0]]
    lat0 = sum(p[1] for p in ring) / len(ring)
    lon0 = sum(p[0] for p in ring) / len(ring)
    pts = _project(ring)
    a = cx = cy = 0.0
    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
        cr = x1 * y2 - x2 * y1
        a += cr
        cx += (x1 + x2) * cr
        cy += (y1 + y2) * cr
    if abs(a) < 1e-6:
        return lon0, lat0
    a *= 0.5
    cx, cy = cx / (6 * a), cy / (6 * a)
    k = math.cos(math.radians(lat0))
    return math.degrees(cx / (EARTH_RADIUS_M * k)), math.degrees(cy / EARTH_RADIUS_M)
