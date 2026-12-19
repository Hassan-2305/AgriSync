"""Scenario catalogue: titles, the real engines each one calls, and validated parameters."""
from dataclasses import dataclass, field
from typing import Callable

from rest_framework import status as http

from config.exceptions import BusinessError

SEED = {"key": "seed", "label": "Random seed", "type": "int", "default": 42, "min": 0, "max": 999999,
        "help": "Same seed + same inputs = same result. Change it to generate a different (but reproducible) set of requests."}


def P(key, label, type_, default, **kw):
    return {"key": key, "label": label, "type": type_, "default": default, **kw}


@dataclass
class Spec:
    key: str
    title: str
    tagline: str
    summary: str
    engines: list
    params: list
    run: Callable = None
    icon: str = "flask"
    order: int = 0

    def meta(self):
        return {"key": self.key, "title": self.title, "tagline": self.tagline, "summary": self.summary, "engines": self.engines,
                "params": self.params, "icon": self.icon, "order": self.order}


def _bad(msg):
    return BusinessError(msg, code="validation_error", status_code=http.HTTP_400_BAD_REQUEST)


def clean_params(spec, raw):
    raw = raw or {}
    if not isinstance(raw, dict):
        raise _bad("params must be an object")
    known = {p["key"] for p in spec.params}
    unknown = set(raw) - known
    if unknown:
        raise _bad(f"Unknown parameter(s): {', '.join(sorted(unknown))}")
    out = {}
    for p in spec.params:
        v = raw.get(p["key"], None)
        if v is None or v == "":
            v = p["default"]
        t = p["type"]
        if v is None:
            out[p["key"]] = None
            continue
        try:
            if t == "int":
                v = int(v)
            elif t == "float":
                v = float(v)
            elif t == "bool":
                v = v if isinstance(v, bool) else str(v).lower() in ("1", "true", "yes", "on")
            elif t == "choice":
                if v not in {c["value"] for c in p["choices"]}:
                    raise ValueError
            elif t == "text":
                v = str(v)[:80]
        except (TypeError, ValueError):
            raise _bad(f"'{p['label']}' has an invalid value.")
        if t in ("int", "float") and v is not None:
            if "min" in p and v < p["min"] or "max" in p and v > p["max"]:
                raise _bad(f"'{p['label']}' must be between {p['min']} and {p['max']}.")
        out[p["key"]] = v
    return out


SPECS = {}


def register(spec):
    SPECS[spec.key] = spec
    return spec


def get(key):
    spec = SPECS.get(key)
    if spec is None:
        raise BusinessError("Unknown scenario.", code="not_found", status_code=http.HTTP_404_NOT_FOUND)
    return spec


def catalogue():
    return [s.meta() for s in sorted(SPECS.values(), key=lambda s: s.order)]


def _load():
    from . import s1_monsoon, s2_breakdown, s3_operators, s4_tools, s5_dispute, s6_payments  # noqa: F401  (registers on import)


_load_done = False


def ensure_loaded():
    global _load_done
    if not _load_done:
        _load()
        _load_done = True
