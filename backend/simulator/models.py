"""
Stored SNAPSHOTS of simulation runs. Nothing else is persisted by the simulator: every scenario runs inside a
database transaction that is ALWAYS rolled back, so the live bookings, reservations, invoices, tool rentals ...
are never changed. The result JSON stored here is all that survives a run (see docs/v2/simulator.md).
"""
from django.conf import settings
from django.db import models


class SimulationRun(models.Model):
    class Status(models.TextChoices):
        RUNNING = "running", "Running"
        COMPLETED = "completed", "Completed"
        FAILED = "failed", "Failed"

    scenario = models.CharField(max_length=40, db_index=True)
    title = models.CharField(max_length=120)
    params = models.JSONField(default=dict)
    seed = models.PositiveIntegerField(default=42)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.RUNNING)
    started_at = models.DateTimeField(auto_now_add=True)
    finished_at = models.DateTimeField(null=True, blank=True)
    duration_ms = models.PositiveIntegerField(null=True, blank=True)
    result = models.JSONField(default=dict, blank=True)
    timeline = models.JSONField(default=list, blank=True)
    metrics_before = models.JSONField(default=dict, blank=True)
    metrics_after = models.JSONField(default=dict, blank=True)
    narrative = models.JSONField(default=list, blank=True)
    assumptions = models.JSONField(default=list, blank=True)
    isolation = models.JSONField(default=dict, blank=True)
    error = models.TextField(blank=True)
    created_by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")

    class Meta:
        ordering = ["-started_at", "-id"]
        indexes = [models.Index(fields=["-started_at"])]

    def __str__(self):
        return f"SIMULATED run #{self.pk} {self.scenario} ({self.status})"
