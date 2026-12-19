from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    """Custom user so we can attach a business role. Managers see everything; operators are limited."""

    class Role(models.TextChoices):
        MANAGER = "manager", "Manager"
        OPERATOR = "operator", "Equipment operator"

    role = models.CharField(max_length=20, choices=Role.choices, default=Role.MANAGER)

    @property
    def is_manager(self):
        return self.role == self.Role.MANAGER
