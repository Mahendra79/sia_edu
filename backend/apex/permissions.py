from rest_framework.permissions import SAFE_METHODS, BasePermission

from accounts.permissions import IsActiveAuthenticated, IsAdminUserRole


class IsAdminOrMonitor(BasePermission):
    """Admins can do everything; a monitor can only look."""

    def has_permission(self, request, view):
        if IsAdminUserRole().has_permission(request, view):
            return True
        return (
            request.method in SAFE_METHODS
            and IsActiveAuthenticated().has_permission(request, view)
            and request.user.is_apex_monitor
        )
