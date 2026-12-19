from decimal import Decimal

from django.db import models


class Village(models.Model):
    name = models.CharField(max_length=80, unique=True)
    # Rough distance from the depot; reserved for travel-time-aware scheduling (Phase 2)
    distance_km = models.DecimalField(max_digits=5, decimal_places=1, default=0)
    district = models.CharField(max_length=60, blank=True, default="Indore")
    # Village centre point, used for weather lookups, the map and straight-line travel estimates.
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class LandUnit(models.Model):
    """
    Land measurement units with a CONFIGURABLE acres-per-unit factor.
    A bigha differs from district to district, so we never hardcode it: edit it in Django admin.
    """

    code = models.SlugField(max_length=20, unique=True)  # acre, bigha, hectare...
    name = models.CharField(max_length=40)
    acres_per_unit = models.DecimalField(max_digits=10, decimal_places=5)
    note = models.CharField(max_length=200, blank=True)

    class Meta:
        ordering = ["code"]
        constraints = [models.CheckConstraint(condition=models.Q(acres_per_unit__gt=0), name="landunit_factor_positive")]

    def __str__(self):
        return f"{self.name} ({self.acres_per_unit} acre)"


class Farmer(models.Model):
    name = models.CharField(max_length=120)
    email = models.EmailField(blank=True)
    phone = models.CharField(max_length=15, unique=True)
    village = models.ForeignKey(Village, on_delete=models.PROTECT, related_name="farmers")
    address = models.CharField(max_length=250, blank=True)
    land_area = models.DecimalField(max_digits=8, decimal_places=2, default=0, help_text="Area in the original unit")
    land_unit = models.ForeignKey(LandUnit, on_delete=models.PROTECT, related_name="+")
    area_acres = models.DecimalField(max_digits=9, decimal_places=2, default=0, editable=False)
    notes = models.TextField(blank=True)
    # Soft delete: farmers with bookings/invoices are deactivated, never removed.
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["name"]
        indexes = [models.Index(fields=["village"]), models.Index(fields=["is_active"])]
        constraints = [models.CheckConstraint(condition=models.Q(land_area__gte=0), name="farmer_land_area_non_negative")]

    def save(self, *args, **kwargs):
        # Standardise once, at save time, so every other screen can just use area_acres.
        self.area_acres = (Decimal(self.land_area) * self.land_unit.acres_per_unit).quantize(Decimal("0.01"))
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.name} ({self.village})"
