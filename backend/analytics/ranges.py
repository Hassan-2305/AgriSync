"""Date ranges and agricultural seasons for every report. The ONLY place where season months are defined.

All ranges are inclusive local dates (Asia/Kolkata). `start_dt` / `end_dt` are timezone-aware datetimes [start, end) for
filtering timestamp columns.
"""
import calendar
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta

from django.utils import timezone
from rest_framework import status

from config.exceptions import BusinessError

# Season definitions: (first month, last month), inclusive; a season may wrap the year end (rabi Nov-Mar).
# Zaid (Apr-May) is the short summer gap between rabi and kharif, kept so every month belongs to exactly one season.
SEASONS = {
    "kharif": {"label": "Kharif", "months": (6, 10)},
    "rabi": {"label": "Rabi", "months": (11, 3)},
    "zaid": {"label": "Zaid", "months": (4, 5)},
}
MAX_CUSTOM_DAYS = 1100
PRESETS = ("today", "week", "month", "season", "last12", "custom")


def season_of_month(month):
    for key, s in SEASONS.items():
        a, b = s["months"]
        if (a <= b and a <= month <= b) or (a > b and (month >= a or month <= b)):
            return key
    return "zaid"  # unreachable: the three seasons cover all 12 months


def season_label(key):
    return SEASONS[key]["label"]


def season_bounds(today):
    """(key, start_date, end_date) of the season that contains `today`."""
    key = season_of_month(today.month)
    a, b = SEASONS[key]["months"]
    if a <= b:
        start = date(today.year, a, 1)
        end = date(today.year, b, calendar.monthrange(today.year, b)[1])
    else:  # wraps the year end
        start_year = today.year if today.month >= a else today.year - 1
        start = date(start_year, a, 1)
        end = date(start_year + 1, b, calendar.monthrange(start_year + 1, b)[1])
    return key, start, end


@dataclass(frozen=True)
class DateRange:
    preset: str
    label: str
    start: date
    end: date  # inclusive

    @property
    def start_dt(self):
        return timezone.make_aware(datetime.combine(self.start, time.min))

    @property
    def end_dt(self):
        return timezone.make_aware(datetime.combine(self.end + timedelta(days=1), time.min))

    @property
    def days(self):
        return (self.end - self.start).days + 1

    def elapsed_days(self, today=None):
        """Days of the range that have already started (utilisation is only meaningful for time that has passed)."""
        today = today or timezone.localdate()
        last = min(self.end, today)
        return max(0, (last - self.start).days + 1)

    def as_dict(self):
        return {"preset": self.preset, "label": self.label, "start": self.start.isoformat(), "end": self.end.isoformat(), "days": self.days}


def _bad(message, code="invalid_range"):
    return BusinessError(message, code=code, status_code=status.HTTP_400_BAD_REQUEST)


def _parse_date(value, name):
    try:
        return date.fromisoformat(value)
    except (TypeError, ValueError):
        raise _bad(f"{name} must be a date like 2026-12-31.")


def resolve_range(preset="month", start=None, end=None, today=None):
    today = today or timezone.localdate()
    preset = (preset or "month").lower()
    if preset == "today":
        return DateRange("today", "Today", today, today)
    if preset == "week":
        monday = today - timedelta(days=today.weekday())
        return DateRange("week", "This week", monday, monday + timedelta(days=6))
    if preset == "month":
        last = calendar.monthrange(today.year, today.month)[1]
        return DateRange("month", "This month", today.replace(day=1), today.replace(day=last))
    if preset == "season":
        key, s, e = season_bounds(today)
        return DateRange("season", f"{season_label(key)} season {s:%b %Y} - {e:%b %Y}", s, e)
    if preset == "last12":
        # 12 whole months ending with the current one.
        month_index = today.year * 12 + today.month - 1 - 11
        first = date(month_index // 12, month_index % 12 + 1, 1)
        last = calendar.monthrange(today.year, today.month)[1]
        return DateRange("last12", "Last 12 months", first, today.replace(day=last))
    if preset == "custom":
        if not start or not end:
            raise _bad("A custom range needs both start and end dates.", "range_incomplete")
        s, e = _parse_date(start, "start"), _parse_date(end, "end")
        if s > e:
            raise _bad("The start date must not be after the end date.")
        if (e - s).days + 1 > MAX_CUSTOM_DAYS:
            raise _bad(f"A custom range can cover at most {MAX_CUSTOM_DAYS} days.")
        return DateRange("custom", f"{s:%d %b %Y} - {e:%d %b %Y}", s, e)
    raise _bad(f"Unknown range '{preset}'. Use one of: {', '.join(PRESETS)}.", "unknown_range")


def range_from_request(request, default="month"):
    q = request.query_params
    return resolve_range(q.get("range") or default, q.get("start"), q.get("end"))
