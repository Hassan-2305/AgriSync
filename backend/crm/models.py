from decimal import Decimal

from django.db import models


class FarmField(models.Model):
    """
    One agricultural field of a farmer, saved ONCE so a returning farmer never repeats it.
    The size is kept in the unit the farmer used (original_area + unit) AND as standard acres, together
    with the conversion factor that applied at the time, so later factor changes never rewrite history.
    """

    farmer = models.ForeignKey("farmers.Farmer", on_delete=models.CASCADE, related_name="fields")
    name = models.CharField(max_length=100)
    village = models.ForeignKey("farmers.Village", on_delete=models.PROTECT, related_name="fields")
    crop = models.CharField(max_length=60, blank=True, help_text="Current / usual crop, e.g. soybean, wheat")
    original_area = models.DecimalField(max_digits=10, decimal_places=2, help_text="Area as the farmer states it")
    original_unit = models.ForeignKey("farmers.LandUnit", on_delete=models.PROTECT, related_name="+")
    conversion_factor_used = models.DecimalField(max_digits=10, decimal_places=5, help_text="Acres per unit when recorded (snapshot)")
    declared_acres = models.DecimalField(max_digits=10, decimal_places=2, help_text="original_area x conversion_factor_used")
    # Optional map data (GeoJSON Polygon in lon/lat). mapped_acres is an ESTIMATE from the drawn boundary, not a survey.
    geometry = models.JSONField(null=True, blank=True)
    mapped_acres = models.DecimalField(max_digits=10, decimal_places=2, null=True, blank=True)
    latitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    longitude = models.DecimalField(max_digits=9, decimal_places=6, null=True, blank=True)
    notes = models.TextField(blank=True)
    is_active = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["farmer__name", "name"]
        indexes = [models.Index(fields=["village"]), models.Index(fields=["farmer"])]
        constraints = [models.CheckConstraint(condition=models.Q(declared_acres__gt=0), name="farmfield_area_positive")]

    def __str__(self):
        return f"{self.farmer} - {self.name}"


class FieldCropRecord(models.Model):
    """Crop history: what was grown on a field in which season."""

    class Season(models.TextChoices):
        KHARIF = "kharif", "Kharif (monsoon)"
        RABI = "rabi", "Rabi (winter)"
        ZAID = "zaid", "Zaid (summer)"

    field = models.ForeignKey(FarmField, on_delete=models.CASCADE, related_name="crop_history")
    crop = models.CharField(max_length=60)
    season = models.CharField(max_length=10, choices=Season.choices)
    year = models.PositiveSmallIntegerField()
    notes = models.CharField(max_length=200, blank=True)

    class Meta:
        ordering = ["-year", "season"]
        constraints = [models.UniqueConstraint(fields=["field", "season", "year"], name="one_crop_per_field_season")]
