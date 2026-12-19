"""Role rules enforced on the backend (the frontend only hides buttons; this is the real check)."""
from rest_framework.permissions import SAFE_METHODS, BasePermission


class IsManager(BasePermission):
    """Managers only (used for finance)."""

    def has_permission(self, request, view):
        return bool(request.user and request.user.is_authenticated and request.user.role == "manager")


class ManagerOrOperatorReadOnly(BasePermission):
    """
    Default for every endpoint.
      manager  -> everything
      operator -> read-only, plus the view actions listed in `view.operator_actions`
                  (bookings: start, complete)
    """

    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated):
            return False
        if user.role == "manager":
            return True
        if request.method in SAFE_METHODS:
            return True
        return getattr(view, "action", None) in getattr(view, "operator_actions", ())
