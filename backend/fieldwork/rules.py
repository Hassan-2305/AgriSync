"""Tunable thresholds for field work. Override any of them in settings.py (FIELDWORK_RULES = {...}); nothing is hidden in code."""
from django.conf import settings

DEFAULTS = {
    # Recorded vs declared/mapped area: differences above this percentage are sent to a manager (neutral wording).
    "acre_dispute_pct": 15,
    # Fuel review rules.
    "fuel_spike_pct": 40,            # litres/hour more than this % above the machine's own median
    "fuel_min_samples": 3,           # need at least this many consumption readings before the spike rule applies
    "fuel_repeat_window_hours": 24,  # two fills closer together than this ...
    "fuel_repeat_min_hours": 1.0,    # ... with fewer engine hours than this between them are flagged
    # Used only when nobody types a price and the machine has no earlier fill. Edit to your local diesel price.
    "fuel_default_price": "92.00",
    # Offline / upload limits.
    "photo_max_bytes": 3_000_000,
    "signature_max_bytes": 400_000,
    "max_downtime_minutes": 24 * 60,
}


def rule(name):
    return {**DEFAULTS, **getattr(settings, "FIELDWORK_RULES", {})}[name]
