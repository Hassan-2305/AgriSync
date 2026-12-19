from django.contrib.postgres.constraints import ExclusionConstraint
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
