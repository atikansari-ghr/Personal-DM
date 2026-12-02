"""Protected folders (Change Set AC): turn protection on/off, unlock with Face ID / fingerprint or password, lock."""
from __future__ import annotations

from django.http import Http404
from django.utils import timezone
from rest_framework.decorators import api_view, permission_classes
from rest_framework.response import Response

from apps.accounts import passkeys as PK
from apps.accounts import services as AS
from apps.accounts.auth import IsActiveAuthenticated
from apps.core import audit, ratelimit

from . import permissions as P
from . import protection
from .models import Folder
from .serializers import can_protect, folder_json


def _err(msg: str, status: int = 400, **extra):
    return Response({"error": msg, **extra}, status=status)


def _folder(request, pk) -> tuple[P.AccessContext, Folder]:
    """The folder if the person could see it without the lock (rules only); else 404 like any unknown folder."""
    ctx = P.context_for(request)
    folder = Folder.objects.filter(pk=pk, archived_at__isnull=True).first()
    if folder is None or not ctx.base_folder_caps(folder.id) & P.VIEW:
        raise Http404
    # something above it is locked: the person first unlocks that folder (they cannot even see this one)
    root = ctx.locked_root(folder.id)
    if root is not None and root != folder.id:
        raise Http404
    return ctx, folder


def _tell_owner(folder: Folder, actor, event: str, title: str, lines: list[str]) -> None:
    if folder.owner_id is None or folder.owner_id == actor.pk:
        return
    from apps.notify.events import notify

    notify(folder.owner, event, kind="security", key=f"protect:{event}:{folder.id}:{timezone.now():%Y%m%d%H%M%S%f}",
           title=title, lines=lines, link=f"/folders/{folder.id}")


@api_view(["POST"])
@permission_classes([IsActiveAuthenticated])
def folder_protection(request, pk):
    """{"protected": true} locks the folder (and everything below it) at once; {"protected": false} needs the folder
    unlocked on this device first, so removing protection always takes Face ID / fingerprint or the password."""
    ctx, folder = _folder(request, pk)
    if not can_protect(ctx, folder):
        return _err("Only the folder's owner, someone who manages its permissions or the main administrator can change its protection.", 403)
    want = bool(request.data.get("protected"))
    if want == folder.protected:
        return Response(folder_json(ctx, folder))
    if not want and ctx.is_locked(folder.id):
        return _err("Unlock the folder first.", 403, code="folder_locked", folder=str(folder.id))
    folder.protected = want
    folder.protected_at = timezone.now() if want else None
    folder.protected_by = request.user if want else None
    folder.save(update_fields=["protected", "protected_at", "protected_by"])
    if want:
        protection.lock(request, folder.id)
    audit.record("folder.protect" if want else "folder.unprotect", request=request, target=folder)
    _tell_owner(folder, request.user, "security.protected_folder_changed",
                f"Protection turned {'on' if want else 'off'} for your folder “{folder.name}”",
                [f"{request.user.display_name} turned protection {'on' if want else 'off'} for this folder."])
    request._pd_access = None
    return Response(folder_json(P.context_for(request), folder))


@api_view(["POST"])
@permission_classes([IsActiveAuthenticated])
def folder_unlock(request, pk):
    """Unlock a protected folder on this device.

    {"step": "options"}            -> passkey challenge (user verification required: Face ID, fingerprint, PIN)
    {"credential": {...}}          -> verify the passkey
    {"password": "...", "code": ""} -> account password (+ authenticator code when the account has one)
    """
    ctx, folder = _folder(request, pk)
    if not folder.protected:
        return _err("This folder is not protected.")
    user = request.user
    bucket = f"unlock:{user.pk}"
    if ratelimit.too_many(bucket, 8, 900):
        return _err("Too many attempts. Please wait a few minutes.", 429)
    data = request.data
    if data.get("step") == "options":
        try:
            return Response(PK.authentication_options(request.session, user=user, purpose="unlock", prefer=PK.preferred(request)))
        except PK.PasskeyError as exc:
            return _err(str(exc))
    method = ""
    if data.get("credential"):
        try:
            PK.authenticate(request.session, data["credential"], purpose="unlock", user=user)
            method = "passkey"
        except PK.PasskeyError as exc:
            ratelimit.hit(bucket)
            return _err(str(exc))
    elif data.get("password"):
        if not user.has_usable_password() or not user.check_password(data["password"]):
            ratelimit.hit(bucket)
            audit.record("folder.unlock", request=request, target=folder, outcome="failure", method="password")
            return _err("Verification failed.")
        if user.totp_enabled and not AS.verify_second_factor(user, data.get("code", ""), data.get("recovery_code", "")):
            return _err("Enter the code from your authenticator app.", 400, code="totp_required")
        method = "password+totp" if user.totp_enabled else "password"
    else:
        return _err("Confirm it's you with Face ID, fingerprint or your password.")
    until = protection.unlock(request, folder.id)
    # unlocking also counts as a fresh confirmation for sensitive account changes on this device
    request.session["reauth_at"] = timezone.now().isoformat()
    audit.record("folder.unlock", request=request, target=folder, method=method,
                 by_other=folder.owner_id is not None and folder.owner_id != user.pk)
    _tell_owner(folder, user, "security.protected_folder_opened", f"Your protected folder “{folder.name}” was opened",
                [f"{user.display_name} unlocked this folder ({'passkey' if method == 'passkey' else 'password'}) at {timezone.localtime():%d %b %Y %H:%M}."])
    request._pd_access = None
    return Response({"unlocked_until": until, "minutes": protection.unlock_minutes(),
                     "folder": folder_json(P.context_for(request), folder)})


@api_view(["POST"])
@permission_classes([IsActiveAuthenticated])
def folders_lock(request):
    """Lock protected folders on this device again: one ({"folder": id}) or all (the app calls this when it goes to
    the background, and on sign-out)."""
    n = protection.lock(request, request.data.get("folder") or None)
    if n:
        audit.record("folder.lock", request=request, count=n)
    return Response({"locked": n})
