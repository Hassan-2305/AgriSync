"""One error shape for the whole API:  {"error": {"code", "message", "details"}}"""
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import status
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.response import Response
from rest_framework.views import exception_handler


class BusinessError(Exception):
    """Raised by services.py when a business rule is violated (maps to HTTP 409 by default)."""

    def __init__(self, message, code="business_rule", status_code=status.HTTP_409_CONFLICT, details=None):
        super().__init__(message)
        self.message = message
        self.code = code
        self.status_code = status_code
        self.details = details


def _first_message(data):
    """Flatten DRF's nested validation errors into one readable sentence."""
    if isinstance(data, dict):
        for field, value in data.items():
            msg = _first_message(value)
            return msg if field in ("non_field_errors", "detail") else f"{field}: {msg}"
    if isinstance(data, list) and data:
        return _first_message(data[0])
    return str(data)


def api_exception_handler(exc, context):
    if isinstance(exc, BusinessError):
        body = {"error": {"code": exc.code, "message": exc.message, "details": exc.details}}
        return Response(body, status=exc.status_code)
    if isinstance(exc, DjangoValidationError):
        exc = DRFValidationError(exc.message_dict if hasattr(exc, "error_dict") else exc.messages)

    response = exception_handler(exc, context)
    if response is None:
        return None  # unhandled -> Django 500 (visible in logs)
    data = response.data
    if isinstance(exc, DRFValidationError):
        code, message = "validation_error", _first_message(data)
    else:
        code = getattr(exc, "default_code", "error")
        message = _first_message(data)
    response.data = {"error": {"code": code, "message": message, "details": data if isinstance(data, (dict, list)) else None}}
    return response
