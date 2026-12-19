"""Persisted state of operational alerts. The alerts themselves are NEVER stored: they are computed from live rows on every
request (see actions.py). Only the manager's decision about an alert (acknowledged / resolved / snoozed) is kept here,
keyed by the alert's stable key (e.g. `maintenance:12`)."""
from django.conf import settings
from django.db import models


class AlertState(models.Model):
    class Status(models.TextChoices):
        OPEN = "open", "Open"
        ACKNOWLEDGED = "acknowledged", "Acknowledged"
        RESOLVED = "resolved", "Resolved"
        SNOOZED = "snoozed", "Snoozed"

    key = models.CharField(max_length=120, unique=True)
    alert_type = models.CharField(max_length=40, blank=True)
    title = models.CharField(max_length=250, blank=True, help_text="Snapshot of the last title seen (for audit)")
    status = models.CharField(max_length=14, choices=Status.choices, default=Status.OPEN)
    by = models.ForeignKey(settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+")
    at = models.DateTimeField(null=True, blank=True, help_text="When the status was last changed by a person")
    note = models.CharField(max_length=300, blank=True)
    snoozed_until = models.DateTimeField(null=True, blank=True)
    # The underlying condition disappeared at this moment. If the same key returns later it is a NEW occurrence (status reset to open).
    cleared_at = models.DateTimeField(null=True, blank=True)
    first_seen_at = models.DateTimeField(auto_now_add=True)
    last_seen_at = models.DateTimeField(null=True, blank=True)
    history = models.JSONField(default=list, blank=True, help_text="Short log of status changes [{at, by, status, note}]")

    class Meta:
        ordering = ["-last_seen_at"]
        indexes = [models.Index(fields=["status"]), models.Index(fields=["cleared_at"])]
        constraints = [
            models.CheckConstraint(condition=models.Q(status="snoozed", snoozed_until__isnull=False) | ~models.Q(status="snoozed"),
                                   name="alertstate_snooze_has_until"),
        ]

    def __str__(self):
        return f"{self.key} [{self.status}]"
