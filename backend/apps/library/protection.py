"""Protected folders (Change Set AC).

A protected folder — and everything below it — is locked for everyone, the main administrator included, until the
person confirms it's them again on that device: a Face ID / fingerprint / device-PIN passkey (user verification
required) or the account password (plus the authenticator code when the account has one). An unlock is stored in the
server-side session of that device only, lasts ``documents.protected_unlock_minutes`` and ends early when the app
goes to the background (the browser calls ``lock``) or the person signs out.

This is an access lock enforced on the server, not encryption: while locked, the folder's documents are left out of
every list, search, snippet, count, preview, download, export, AI answer, share link and offline copy, because all of
them go through ``permissions.AccessContext``. Notifications about a protected document are generic.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta

from django.utils import timezone

from apps.core import config

SESSION_KEY = "pd_unlocked"


def unlock_minutes() -> int:
    return max(1, int(config.get("documents.protected_unlock_minutes")))


def _session(request_or_session):
    """The session of a request (or a session itself); None for requests without one (in-process probes)."""
    if hasattr(request_or_session, "get") and hasattr(request_or_session, "__setitem__"):
        return request_or_session
    return getattr(request_or_session, "session", None)


def unlocked_ids(request_or_session) -> set:
    """Protected folder ids unlocked in this session and not yet expired."""
    session = _session(request_or_session)
    if session is None:
        return set()
    raw = session.get(SESSION_KEY) or {}
    now, out, live = timezone.now(), set(), {}
    for fid, until in raw.items():
        try:
            if datetime.fromisoformat(until) > now:
                out.add(uuid.UUID(fid))
                live[fid] = until
        except (ValueError, TypeError):
            continue
    if live != raw:
        session[SESSION_KEY] = live
    return out


def unlocked_until(request_or_session, folder_id) -> str | None:
    session = _session(request_or_session)
    until = (session.get(SESSION_KEY) or {}).get(str(folder_id))
    return until if until and str(folder_id) in {str(i) for i in unlocked_ids(session)} else None


def unlock(request_or_session, folder_id) -> str:
    session = _session(request_or_session)
    raw = dict(session.get(SESSION_KEY) or {})
    until = (timezone.now() + timedelta(minutes=unlock_minutes())).isoformat()
    raw[str(folder_id)] = until
    session[SESSION_KEY] = raw
    return until


def lock(request_or_session, folder_id=None) -> int:
    """Lock one protected folder again, or all of them (``folder_id`` None). Returns how many were unlocked."""
    session = _session(request_or_session)
    raw = dict(session.get(SESSION_KEY) or {})
    n = len(raw) if folder_id is None else int(str(folder_id) in raw)
    if folder_id is None:
        raw = {}
    else:
        raw.pop(str(folder_id), None)
    session[SESSION_KEY] = raw
    return n


def protected_root(folder_id):
    """The outermost protected folder at or above ``folder_id`` (database walk, for code without a context)."""
    from .models import Folder

    root, node, seen = None, Folder.objects.filter(pk=folder_id).values("id", "parent_id", "protected").first(), 0
    while node is not None and seen < 256:
        if node["protected"]:
            root = node["id"]
        node = Folder.objects.filter(pk=node["parent_id"]).values("id", "parent_id", "protected").first() if node["parent_id"] else None
        seen += 1
    return root


def is_protected(obj) -> bool:
    """True when a document or folder lies in a protected folder (whether or not anyone has unlocked it)."""
    from .models import Folder

    folder_id = obj.id if isinstance(obj, Folder) else getattr(obj, "folder_id", None)
    return folder_id is not None and protected_root(folder_id) is not None
