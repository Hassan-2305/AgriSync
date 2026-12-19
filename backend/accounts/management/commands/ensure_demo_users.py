"""Creates DEVELOPMENT-ONLY demo logins. Never run with these passwords in production."""
from django.core.management.base import BaseCommand

from accounts.models import User

DEMO_USERS = [
    # username, password, role, first, last, is_superuser
    ("manager", "Krishi@123", "manager", "Dharti", "Manager", True),
    ("operator1", "Krishi@123", "operator", "Ramesh", "Patidar", False),
]


class Command(BaseCommand):
    help = "Create the development demo users (idempotent; does not reset existing passwords)."

    def handle(self, *args, **options):
        for username, password, role, first, last, is_super in DEMO_USERS:
            user, created = User.objects.get_or_create(
                username=username,
                defaults=dict(role=role, first_name=first, last_name=last, is_staff=is_super, is_superuser=is_super),
            )
            if created:
                user.set_password(password)
                user.save()
            self.stdout.write(f"{'created' if created else 'exists '} {username} ({role})")
