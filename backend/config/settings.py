"""Django settings for KrishiFlow. Everything environment-specific comes from .env."""
import os
from datetime import timedelta
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "dev-only-insecure-key")
DEBUG = os.environ.get("DJANGO_DEBUG", "1") == "1"
ALLOWED_HOSTS = os.environ.get("DJANGO_ALLOWED_HOSTS", "*").split(",")

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "django.contrib.postgres",  # needed for exclusion constraints / range types
    "rest_framework",
    "django_filters",
    "drf_spectacular",
    "corsheaders",
    "accounts",
    "farmers",
    "equipment",
    "bookings",
    "scheduling",
    "finance",
    "dashboard",
    "crm",
    "weather",
    "fieldwork",
    "fleet",
    "toolrental",
    "analytics",
    "simulator",
    "geo",
    "search",
    "config",  # hosts the platform management commands (seed_all, seed_scale, check_demo_consistency)
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ]
        },
    }
]

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": os.environ.get("POSTGRES_DB", "krishiflow"),
        "USER": os.environ.get("POSTGRES_USER", "krishiflow"),
        "PASSWORD": os.environ.get("POSTGRES_PASSWORD", ""),
        "HOST": os.environ.get("POSTGRES_HOST", "db"),
        "PORT": os.environ.get("POSTGRES_PORT", "5432"),
    }
}

AUTH_USER_MODEL = "accounts.User"
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
]

LANGUAGE_CODE = "en-in"
TIME_ZONE = "Asia/Kolkata"
USE_TZ = True
STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

CORS_ALLOW_ALL_ORIGINS = DEBUG  # dev only; the Vite proxy normally makes this unnecessary

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["rest_framework_simplejwt.authentication.JWTAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["accounts.permissions.ManagerOrOperatorReadOnly"],
    "DEFAULT_FILTER_BACKENDS": [
        "django_filters.rest_framework.DjangoFilterBackend",
        "rest_framework.filters.SearchFilter",
        "rest_framework.filters.OrderingFilter",
    ],
    "DEFAULT_PAGINATION_CLASS": "config.pagination.StandardPagination",
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "EXCEPTION_HANDLER": "config.exceptions.api_exception_handler",
    "COERCE_DECIMAL_TO_STRING": False,  # money/quantities are JSON numbers everywhere (consistent for the UI)
}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=30),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=1),
}

SPECTACULAR_SETTINGS = {
    "TITLE": "KrishiFlow API",
    "DESCRIPTION": "Operations API for an agricultural equipment rental business. "
    "Click Authorize and paste the access token from POST /api/v1/auth/login/.",
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
    "COMPONENT_SPLIT_REQUEST": True,
    "SECURITY": [{"jwtAuth": []}],
    "SWAGGER_UI_SETTINGS": {"persistAuthorization": True},
}

# ---- Scheduling configuration (see scheduling/scheduler.py) ----
SCHEDULE_DAY_START_HOUR = int(os.environ.get("SCHEDULE_DAY_START_HOUR", 6))
SCHEDULE_DAY_END_HOUR = int(os.environ.get("SCHEDULE_DAY_END_HOUR", 18))
SCHEDULE_HORIZON_DAYS = int(os.environ.get("SCHEDULE_HORIZON_DAYS", 14))
SCHEDULE_SLOT_MINUTES = int(os.environ.get("SCHEDULE_SLOT_MINUTES", 30))

# ---- Uploaded files (field photos, receipts, signatures) ----
MEDIA_URL = "/media/"
MEDIA_ROOT = BASE_DIR / "media"

# ---- Depot (start point for travel estimates; straight-line distance / average speed, NOT road routing) ----
DEPOT_NAME = os.environ.get("DEPOT_NAME", "Dharti Agri Rentals depot, Indore")
DEPOT_LAT = float(os.environ.get("DEPOT_LAT", 22.7196))
DEPOT_LON = float(os.environ.get("DEPOT_LON", 75.8577))
TRAVEL_SPEED_KMPH = float(os.environ.get("TRAVEL_SPEED_KMPH", 25))

# Field mapping: flag (for manager review) when map-estimated and recorded acres differ by more than this percent.
GEO_DISCREPANCY_THRESHOLD_PCT = float(os.environ.get("GEO_DISCREPANCY_THRESHOLD_PCT", 10))
