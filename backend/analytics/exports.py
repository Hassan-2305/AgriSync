"""Streaming CSV for every report. Correct quoting comes from the csv module; on top of it, text cells that a spreadsheet
could read as a formula (= + - @ tab CR) are prefixed with an apostrophe so exported data can never run code (CSV injection)."""
import csv
from datetime import date, datetime
from decimal import Decimal

from django.http import StreamingHttpResponse
from django.utils import timezone

FORMULA_STARTS = ("=", "+", "-", "@", "\t", "\r")


class _Echo:
    def write(self, value):
        return value


def safe_cell(v):
    if v is None:
        return ""
    if isinstance(v, bool):
        return "yes" if v else "no"
    if isinstance(v, (int, float, Decimal)):
        return str(v)
    if isinstance(v, datetime):
        return timezone.localtime(v).strftime("%Y-%m-%d %H:%M") if timezone.is_aware(v) else v.isoformat()
    if isinstance(v, date):
        return v.isoformat()
    s = str(v)
    return "'" + s if s.startswith(FORMULA_STARTS) else s


def stream_csv(filename, headers, rows):
    writer = csv.writer(_Echo())

    def gen():
        yield "\ufeff"  # BOM: Excel opens UTF-8 (Hindi village names) correctly
        yield writer.writerow([safe_cell(h) for h in headers])
        for r in rows:
            yield writer.writerow([safe_cell(c) for c in r])
    resp = StreamingHttpResponse(gen(), content_type="text/csv; charset=utf-8")
    resp["Content-Disposition"] = f'attachment; filename="{filename}"'
    resp["Cache-Control"] = "no-store"
    return resp


def _fname(report, rng):
    return f"krishiflow-{report}-{rng.start.isoformat()}_{rng.end.isoformat()}.csv"


def build_table(report, rng, params):
    """-> (filename, headers, rows) for one report."""
    from . import intelligence as iq
    from . import profitability as pf
    if report == "profitability":
        d = pf.machine_profitability(rng, category=params.get("category") or None)
        keys = ["rank", "code", "name", "category_label", "jobs", "operating_hours", "acres", "revenue_invoiced", "revenue_collected", "fuel_cost",
                "maintenance_cost", "operator_cost", "operating_contribution", "cost_per_hour", "utilisation_pct", "idle_hours", "flags"]
        heads = ["Rank", "Code", "Machine", "Category", "Jobs", "Operating hours", "Acres", "Revenue invoiced (Rs)", "Cash collected share (Rs)", "Fuel (Rs)",
                 "Maintenance (Rs)", "Operator cost (Rs)", "Operating contribution - not accounting profit (Rs)", "Cost per hour (Rs)", "Utilisation %", "Idle hours", "Flags"]
        rows = [[(", ".join(r[k]) if k == "flags" else r[k]) for k in keys] for r in d["rows"]]
        return _fname(report, rng), heads, rows
    if report == "villages":
        d = iq.village_report(rng)
        keys = ["village", "district", "bookings", "completed", "cancelled", "acres", "revenue_invoiced", "cash_collected", "outstanding", "overdue"]
        heads = ["Village", "District", "Bookings", "Completed", "Cancelled", "Acres", "Invoiced (Rs)", "Cash collected (Rs)", "Outstanding now (Rs)", "Overdue now (Rs)"]
        return _fname(report, rng), heads, [[r[k] for k in keys] for r in d["rows"]]
    if report == "services":
        d = iq.service_report(rng)
        keys = ["service", "billing_unit", "bookings", "completed", "cancelled", "quantity", "revenue_invoiced", "avg_ticket"]
        heads = ["Service", "Unit", "Bookings", "Completed", "Cancelled", "Quantity", "Invoiced (Rs)", "Average invoice (Rs)"]
        return _fname(report, rng), heads, [[r[k] for k in keys] for r in d["rows"]]
    if report == "crops":
        d = iq.crop_report(rng)
        heads = ["Crop", "Total bookings"] + d["services"]
        return _fname(report, rng), heads, [[r["crop"], r["total"]] + [r["services"].get(s, 0) for s in d["services"]] for r in d["rows"]]
    if report == "seasonal":
        d = iq.seasonal_report(rng)
        heads = ["Month", "Season", "Bookings", "Completed", "Invoiced (Rs)"] + d["service_names"]
        rows = [[m["month"], m["season_label"], m["bookings"], m["completed"], m["revenue_invoiced"]] + [m["services"].get(s, 0) for s in d["service_names"]] for m in d["months"]]
        return _fname(report, rng), heads, rows
    if report == "service-levels":
        d = iq.service_level_report(rng)
        wait = {w["service"]: w for w in d["waiting"]["by_service"]}
        ot = {o["service"]: o for o in d["on_time"]["by_service"]}
        heads = ["Service", "Jobs with a start", "Average wait (h)", "Median wait (h)", "90th percentile wait (h)", "On time", "Late", "Not measurable", "On time %"]
        rows = []
        for s in sorted(set(wait) | set(ot)):
            w, o = wait.get(s, {}), ot.get(s, {})
            rows.append([s, w.get("count"), w.get("avg_hours"), w.get("median_hours"), w.get("p90_hours"), o.get("on_time"), o.get("late"), o.get("unmeasurable"), o.get("on_time_pct")])
        return _fname(report, rng), heads, rows
    if report == "downtime":
        d = iq.downtime_report(rng)
        keys = ["code", "name", "category_label", "incidents", "downtime_hours", "downtime_pct", "work_orders", "preventive_orders", "breakdown_orders", "inspections", "maintenance_cost"]
        heads = ["Code", "Machine", "Category", "Breakdown incidents", "Downtime (h)", "Downtime % of calendar hours", "Work orders", "Preventive", "Breakdown repairs", "Inspections", "Maintenance cost (Rs)"]
        return _fname(report, rng), heads, [[r[k] for k in keys] for r in d["rows"]]
    if report == "bookings":
        d = iq.drilldown(rng, params["dimension"], params["value"])
        keys = ["reference", "farmer", "village", "service", "crop", "status", "requested_date", "quantity", "invoiced", "paid", "outstanding"]
        heads = ["Reference", "Farmer", "Village", "Service", "Crop", "Status", "Requested date", "Quantity", "Invoiced (Rs)", "Paid (Rs)", "Outstanding (Rs)"]
        return _fname(f"bookings-{params['dimension']}", rng), heads, [[r[k] for k in keys] for r in d["rows"]]
    return None
