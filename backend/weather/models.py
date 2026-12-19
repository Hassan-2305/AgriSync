from django.conf import settings
from django.db import models


class WeatherRule(models.Model):
    """
    Configurable rainfall rule for a crop, e.g. soybean: 100 mm accumulated over 7 days opens a POTENTIAL sowing window.
    The numbers are business-configurable defaults, NOT universal agronomic advice.
    """

    crop = models.CharField(max_length=60, unique=True)
    accumulation_days = models.PositiveSmallIntegerField(default=7)
    rainfall_threshold_mm = models.DecimalField(max_digits=6, decimal_places=1, default=100)
    is_active = models.BooleanField(default=True)
    notes = models.CharField(max_length=250, blank=True)

    class Meta:
        ordering = ["crop"]
        constraints = [
            models.CheckConstraint(condition=models.Q(accumulation_days__gte=1, accumulation_days__lte=30), name="weatherrule_days_1_30"),
            models.CheckConstraint(condition=models.Q(rainfall_threshold_mm__gt=0), name="weatherrule_threshold_positive"),
        ]

    def __str__(self):
        return f"{self.crop}: {self.rainfall_threshold_mm} mm / {self.accumulation_days} d"


class WeatherSetting(models.Model):
    """Single-row switchboard. Scheduling restrictions are OFF until a manager turns them on."""

    restrictions_enabled = models.BooleanField(default=False, help_text="Let the scheduler avoid dates with heavy forecast rain or villages marked not ready")
    heavy_rain_mm = models.DecimalField(max_digits=5, decimal_places=1, default=25, help_text="Forecast daily rain at or above this is treated as heavy")
    readiness_valid_days = models.PositiveSmallIntegerField(default=3, help_text="How long a manager's field-condition confirmation stays valid")
    cache_ttl_minutes = models.PositiveSmallIntegerField(default=60)
    forecast_days = models.PositiveSmallIntegerField(default=7)

    class Meta:
        verbose_name = "weather setting"

    @classmethod
    def get(cls):
        obj, _ = cls.objects.get_or_create(pk=1)
        return obj

    def save(self, *args, **kwargs):
        self.pk = 1
        super().save(*args, **kwargs)


class VillageWeather(models.Model):
    """Last good Open-Meteo response per village (cache). `daily` rows: {date, precip_mm, tmax, tmin, pop, kind: past|today|forecast}."""

    village = models.OneToOneField("farmers.Village", on_delete=models.CASCADE, related_name="weather")
    fetched_at = models.DateTimeField()
    daily = models.JSONField(default=list)
    current_temp_c = models.FloatField(null=True, blank=True)
    current_precip_mm = models.FloatField(null=True, blank=True)
    source = models.CharField(max_length=10, default="live", choices=[("live", "Live"), ("stale", "Stale")])
    last_error = models.CharField(max_length=250, blank=True)

    def __str__(self):
        return f"Weather {self.village} @ {self.fetched_at:%d %b %H:%M}"


class FieldReadiness(models.Model):
    """A manager's confirmation of ACTUAL field conditions. A forecast alone never marks fields ready."""

    class Status(models.TextChoices):
        READY = "ready", "Fields confirmed ready"
        NOT_READY = "not_ready", "Fields not ready (waterlogged / wet)"

    village = models.ForeignKey("farmers.Village", on_delete=models.CASCADE, related_name="readiness_checks")
    field = models.ForeignKey("crm.FarmField", null=True, blank=True, on_delete=models.CASCADE, related_name="readiness_checks")
    crop = models.CharField(max_length=60, blank=True)
    status = models.CharField(max_length=12, choices=Status.choices)
    confirmed_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    confirmed_at = models.DateTimeField(auto_now_add=True)
    notes = models.CharField(max_length=300, blank=True)

    class Meta:
        ordering = ["-confirmed_at"]
        indexes = [models.Index(fields=["village", "-confirmed_at"])]


class WeatherSimulation(models.Model):
    """
    DEMO-ONLY override, always shown as SIMULATED. e.g. pretend 112 mm accumulated, or heavy rain on given dates.
    Never mixed silently with real data: the API marks every affected value with source='simulated'.
    """

    village = models.ForeignKey("farmers.Village", on_delete=models.CASCADE, related_name="simulations")
    label = models.CharField(max_length=120, default="Demo simulation")
    accumulated_mm = models.DecimalField(max_digits=6, decimal_places=1, null=True, blank=True)
    heavy_rain_dates = models.JSONField(default=list, blank=True, help_text="ISO dates treated as heavy-rain days")
    heavy_rain_mm = models.DecimalField(max_digits=5, decimal_places=1, null=True, blank=True)
    is_active = models.BooleanField(default=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, on_delete=models.SET_NULL, related_name="+")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["village", "is_active"])]

    def __str__(self):
        return f"SIMULATED {self.village}: {self.accumulated_mm} mm"
