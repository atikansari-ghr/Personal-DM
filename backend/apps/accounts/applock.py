"""App lock (Change Set AC).

When a person turns on the app lock (My account → Security), a session that has been in the background — or unused —
for longer than their chosen minutes is locked on the server: every API request except the few the lock screen needs
answers 423 ``app_locked`` until the person confirms it's them with a Face ID / fingerprint / device-PIN passkey (user
verification required) or their password. Signing out and the lock screen itself keep working.

"In the background" is measured from the last time the open app showed it was in front of the person: any request
it makes for them, and a presence ping every minute while the page is visible (``X-PD-Presence``). Hidden tabs and a
phone with the app in the background send nothing, so the clock runs. The installed app tells the server it is the
home-screen app with ``X-PD-Display: standalone``; "Installed app only" applies to those sessions.
"""
from __future__ import annotations

from datetime import datetime, timedelta

from django.http import JsonResponse
from django.utils import timezone

from apps.core import config

SEEN, LOCKED, INSTALLED = "applock_seen", "applock_locked", "applock_installed"
# What the lock screen and the rest of the shell need while locked (no documents, folders or settings)
ALLOWED = ("/api/session", "/api/auth/logout", "/api/auth/applock", "/api/health", "/api/auth/csrf", "/api/branding",
           "/api/perf/client")


def mode(user) -> str:
    try:
        return config.get_user(user, "me.app_lock") or "off"
    except Exception:  # noqa: BLE001 - settings unavailable: never lock anyone out
        return "off"


def minutes(user) -> int:
    return max(1, int(config.get_user(user, "me.app_lock_minutes") or 5))


def applies(request) -> bool:
    m = mode(request.user)
    return m == "all" or (m == "installed" and bool(request.session.get(INSTALLED)))


def is_locked(request) -> bool:
    return bool(request.session.get(LOCKED))


def mark_seen(request) -> None:
    request.session[SEEN] = timezone.now().isoformat()


def unlock(request) -> None:
    request.session[LOCKED] = False
    mark_seen(request)


def evaluate(request) -> bool:
    """Update this session's lock state for one request; True when the request must be refused."""
    session = request.session
    if request.META.get("HTTP_X_PD_DISPLAY") == "standalone" and not session.get(INSTALLED):
        session[INSTALLED] = True
    if not applies(request):
        if session.get(LOCKED):
            session[LOCKED] = False
        return False
    now = timezone.now()
    if not session.get(LOCKED):
        seen = session.get(SEEN)
        try:
            idle = now - datetime.fromisoformat(seen) if seen else timedelta(0)
        except ValueError:
            idle = timedelta(0)
        if idle > timedelta(minutes=minutes(request.user)):
            session[LOCKED] = True
    if session.get(LOCKED):
        return not request.path.startswith(ALLOWED)
    background = request.META.get("HTTP_X_PD_BACKGROUND") == "1" and request.META.get("HTTP_X_PD_PRESENCE") != "1"
    if not background:  # the person is using the app (or it is visible in front of them)
        last = session.get(SEEN)
        if not last or now - datetime.fromisoformat(last) > timedelta(seconds=20):  # bounded session writes
            mark_seen(request)
    return False


def locked_response() -> JsonResponse:
    return JsonResponse({"error": "The app is locked. Confirm it's you to continue.", "code": "app_locked"}, status=423)


class AppLockMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        user = getattr(request, "user", None)
        if user is not None and user.is_authenticated and request.path.startswith("/api/") and evaluate(request):
            return locked_response()
        return self.get_response(request)
