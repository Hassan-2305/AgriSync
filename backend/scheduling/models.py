from django.contrib.postgres.constraints import ExclusionConstraint
from django.conf import settings
from django.contrib.postgres.fields import DateTimeRangeField, RangeBoundary, RangeOperators
from django.db import models
from django.db.models import Func, Q


class TsTzRange(Func):
    """SQL: tstzrange(start, end, '[)') - a half-open time range, so 10:00-12:00 and 12:00-14:00 do NOT clash."""

    function = "TSTZRANGE"
    output_field = DateTimeRangeField()


class Reservation(models.Model):
    """
    One resource (a machine OR an operator) held for one booking over [start, end).
    A seed-drilling booking therefore owns three rows: tractor, seed drill, operator.
    """

    booking = models.ForeignKey("bookings.Booking", on_delete=models.CASCADE, related_name="reservations")
    equipment = models.ForeignKey("equipment.Equipment", null=True, blank=True, on_delete=models.PROTECT, related_name="reservations")
    operator = models.ForeignKey("equipment.Operator", null=True, blank=True, on_delete=models.PROTECT, related_name="reservations")
    start = models.DateTimeField()
    end = models.DateTimeField()

    class Meta:
        ordering = ["start"]
        indexes = [models.Index(fields=["start", "end"])]
        constraints = [
            # Exactly one of equipment / operator is set.
            models.CheckConstraint(
                condition=(Q(equipment__isnull=False) & Q(operator__isnull=True))
                | (Q(equipment__isnull=True) & Q(operator__isnull=False)),
                name="reservation_one_resource",
            ),
            models.CheckConstraint(condition=Q(start__lt=models.F("end")), name="reservation_start_before_end"),
            # The database itself refuses overlapping time ranges for the same machine / the same operator.
            # (Needs the btree_gist extension so "=" on the id column can sit next to "&&" on the range.)
            ExclusionConstraint(
                name="no_equipment_double_booking",
                expressions=[
                    (TsTzRange("start", "end", RangeBoundary()), RangeOperators.OVERLAPS),
                    ("equipment", RangeOperators.EQUAL),
                ],
                condition=Q(equipment__isnull=False),
            ),
            ExclusionConstraint(
                name="no_operator_double_booking",
                expressions=[
                    (TsTzRange("start", "end", RangeBoundary()), RangeOperators.OVERLAPS),
                    ("operator", RangeOperators.EQUAL),
                ],
                condition=Q(operator__isnull=False),
            ),
        ]

    @property
    def resource(self):
        return self.equipment or self.operator

    def __str__(self):
        return f"{self.resource} {self.start:%d %b %H:%M}-{self.end:%H:%M}"


class OperatorLeave(models.Model):
    """A date range (inclusive) when an operator cannot be scheduled: leave, sickness, festival, training..."""

    operator = models.ForeignKey("equipment.Operator", on_delete=models.CASCADE, related_name="leaves")
    start_date = models.DateField()
    end_date = models.DateField()
    reason = models.CharField(max_length=200, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["start_date", "operator__name"]
        indexes = [models.Index(fields=["start_date", "end_date"])]
        constraints = [models.CheckConstraint(condition=Q(start_date__lte=models.F("end_date")), name="leave_dates_valid")]

    def __str__(self):
        return f"{self.operator} off {self.start_date:%d %b}-{self.end_date:%d %b}"


class SchedulingConfig(models.Model):
    """
    The ONE place where the scheduling preferences live (a single row, id=1, editable in admin or via
    PATCH /api/v1/scheduling/config/). These are PREFERENCES: they rank options that already satisfy every
    hard constraint (availability, compatibility, skills, shifts, leave, maintenance, weather, travel).
    A higher weight means that factor matters more. Score = lower is better.
    """

    travel_buffer_enabled = models.BooleanField(default=True, help_text="Require estimated travel time between jobs of the same machine/operator")
    urgency_enabled = models.BooleanField(default=True, help_text="Serve critical/high urgency requests before others")
    aging_hours = models.PositiveIntegerField(default=72, help_text="A waiting request gains one urgency level after this many hours (0 = off). Prevents starvation.")
    weight_load = models.FloatField(default=1.0, help_text="Penalty per job already held by the resource (spreads wear/workload)")
    weight_travel = models.FloatField(default=0.5, help_text="Penalty per estimated km of travel to reach the job")
    weight_idle = models.FloatField(default=0.5, help_text="Penalty per idle hour left before the job on the same day")
    weight_group = models.FloatField(default=2.0, help_text="Bonus for continuing right after a job in the same village")
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "scheduling configuration"

    @classmethod
    def load(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj

    def save(self, *args, **kwargs):
        self.pk = 1
        super().save(*args, **kwargs)

    def __str__(self):
        return "Scheduling configuration"


class SchedulePlan(models.Model):
    """
    A PREVIEWED schedule: a proposal that wrote no reservations. The manager reviews the explanation of each
    item and then approves it; apply re-validates every item against the current state before writing.
    """

    class Status(models.TextChoices):
        PROPOSED = "proposed", "Proposed"
        APPLIED = "applied", "Applied"
        DISCARDED = "discarded", "Discarded"

    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)
    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PROPOSED)
    items = models.JSONField(default=list)
    summary = models.JSONField(default=dict)
    config_snapshot = models.JSONField(default=dict)
    applied_at = models.DateTimeField(null=True, blank=True)
    result = models.JSONField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"Plan #{self.pk} ({self.status})"
