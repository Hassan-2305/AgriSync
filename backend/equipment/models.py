from django.conf import settings
from django.contrib.postgres.fields import ArrayField
from django.db import models


class Category(models.TextChoices):
    TRACTOR = "tractor", "Tractor"
    ROTAVATOR = "rotavator", "Rotavator"
    SEED_DRILL = "seed_drill", "Seed drill"
    COMBINE = "combine_harvester", "Combine harvester"
    STRAW_REAPER = "straw_reaper", "Straw reaper"
    SMALL_TOOL = "small_tool", "Small tool"


# Attachments are pulled by a tractor, so they need one on the same job.
ATTACHMENT_CATEGORIES = [Category.ROTAVATOR, Category.SEED_DRILL, Category.STRAW_REAPER]


class Equipment(models.Model):
    class Status(models.TextChoices):
        AVAILABLE = "available", "Available"
        MAINTENANCE = "maintenance", "Under maintenance"
        OUT_OF_SERVICE = "out_of_service", "Out of service"

    code = models.CharField(max_length=20, unique=True)
    name = models.CharField(max_length=100)
    category = models.CharField(max_length=30, choices=Category.choices)
    brand_model = models.CharField(max_length=100, blank=True)
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.AVAILABLE)
    engine_hours = models.DecimalField(max_digits=8, decimal_places=1, null=True, blank=True)
    next_service_hours = models.DecimalField(max_digits=8, decimal_places=1, null=True, blank=True)
    notes = models.TextField(blank=True)
    # Explicit compatibility: which tractors can pull this attachment. Empty = no tractor can (never assumed).
    compatible_tractors = models.ManyToManyField(
        "self", symmetrical=False, blank=True, related_name="compatible_attachments",
        limit_choices_to={"category": Category.TRACTOR},
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["category", "code"]
        verbose_name_plural = "equipment"
        indexes = [models.Index(fields=["category", "status"])]

    def __str__(self):
        return f"{self.code} - {self.name}"

    @property
    def hours_to_service(self):
        if self.engine_hours is None or self.next_service_hours is None:
            return None
        return self.next_service_hours - self.engine_hours


class Operator(models.Model):
    name = models.CharField(max_length=100)
    phone = models.CharField(max_length=15, blank=True)
    # Which equipment categories this person can run, e.g. ["tractor", "seed_drill"]
    skills = ArrayField(models.CharField(max_length=30, choices=Category.choices), default=list, blank=True)
    is_active = models.BooleanField(default=True)
    shift_start = models.TimeField(default="06:00")
    shift_end = models.TimeField(default="18:00")
    wage_rate = models.DecimalField(max_digits=7, decimal_places=2, null=True, blank=True, help_text="₹ per hour")
    notes = models.TextField(blank=True)
    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="operator_profile"
    )

    class Meta:
        ordering = ["name"]
        constraints = [models.CheckConstraint(condition=models.Q(shift_start__lt=models.F("shift_end")), name="operator_shift_valid")]

    def __str__(self):
        return self.name
