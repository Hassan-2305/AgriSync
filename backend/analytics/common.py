"""Small shared helpers: Decimal money, exact amount splitting, tolerant optional-section execution."""
import logging
from datetime import timedelta
from decimal import ROUND_HALF_UP, Decimal

from django.db import transaction

log = logging.getLogger(__name__)
ZERO = Decimal("0")
CENT = Decimal("0.01")


def D(v):
    if v is None:
        return ZERO
    return v if isinstance(v, Decimal) else Decimal(str(v))


def money(v):
    return D(v).quantize(CENT, rounding=ROUND_HALF_UP)


def hours_between(start, end):
    if not start or not end or end <= start:
        return ZERO
    return (Decimal((end - start).total_seconds()) / Decimal(3600)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def split_amount(amount, weights):
    """Split `amount` over `weights` (list of non-negative Decimals) in whole paise so the parts sum EXACTLY to the amount
    (largest-remainder method). With all-zero weights the first slot takes everything. Never creates or loses a paisa."""
    amount = money(amount)
    n = len(weights)
    if n == 0:
        return []
    total = sum((D(w) for w in weights), ZERO)
    if total <= 0:
        return [amount] + [ZERO] * (n - 1)
    cents = int((amount / CENT).to_integral_value())
    raw = [D(w) * cents / total for w in weights]
    floors = [int(r) for r in raw]  # raw >= 0
    left = cents - sum(floors)
    order = sorted(range(n), key=lambda i: (raw[i] - floors[i], -i), reverse=True)
    for i in order[:left]:
        floors[i] += 1
    return [Decimal(f) * CENT for f in floors]


def safe_section(name, fn, default, warnings):
    """Run an optional section. A missing table / bad row in another app must never make the whole page return 500: the
    section falls back to `default` and its name is added to `warnings` so the UI can say so honestly."""
    try:
        with transaction.atomic():  # savepoint: a failed query must not poison the surrounding transaction
            return fn()
    except Exception:  # noqa: BLE001 - deliberate: optional data source
        log.warning("analytics section %s unavailable", name, exc_info=True)
        warnings.append(name)
        return default


def pct(part, whole, places=1):
    whole = D(whole)
    if whole <= 0:
        return None
    return float((D(part) / whole * 100).quantize(Decimal(1).scaleb(-places), rounding=ROUND_HALF_UP))


def median(values):
    vals = sorted(values)
    if not vals:
        return None
    mid = len(vals) // 2
    return vals[mid] if len(vals) % 2 else (vals[mid - 1] + vals[mid]) / 2


def percentile(values, q):
    vals = sorted(values)
    if not vals:
        return None
    idx = min(len(vals) - 1, max(0, int(round(q * (len(vals) - 1)))))
    return vals[idx]


def days_ago(n, now):
    return now - timedelta(days=n)
