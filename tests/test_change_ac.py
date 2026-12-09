"""Change Set AC — Face ID / fingerprint for the installed app, protected folders, app lock, offline biometric unlock.

Passkeys are exercised with the software authenticator (tests/soft_authenticator.py): genuine WebAuthn responses
that py_webauthn verifies, with and without the user-verification flag (Face ID / fingerprint / PIN vs. a touch-only
security key). Every path through which a document could leave a locked protected folder is checked on the server.
"""
from datetime import date, timedelta

import pytest
from django.utils import timezone

from apps.core import config
from apps.core.models import AuditEvent
from apps.library import protection
from apps.library.models import Document, Folder
from apps.notify.models import Notification
from conftest import PASSWORD, client_for, personal_root, run_jobs, upload
from soft_authenticator import SoftAuthenticator

pytestmark = pytest.mark.django_db
ORIGIN, RP = "https://docs.example.com", "docs.example.com"


@pytest.fixture(autouse=True)
def _origin(settings):
    settings.PUBLIC_ORIGIN = ORIGIN
    settings.CSRF_TRUSTED_ORIGINS = [ORIGIN]


def register(client, auth):
    opts = client.post("/api/me/passkeys", {"step": "options"}, format="json").json()
    r = client.post("/api/me/passkeys", {"credential": auth.register(opts), "name": "Phone"}, format="json")
    assert r.status_code in (200, 201), r.content
    return r


@pytest.fixture
def finance(family, clients):
    """Mom's Finance folder with one statement, a sub-folder and a document there; not yet protected."""
    mom = family["mom"]
    c = clients["mom"]
    r = c.post("/api/folders", {"parent": str(personal_root(mom).id), "name": "Finance"}, format="json")
    assert r.status_code == 201, r.content
    folder = Folder.objects.get(pk=r.json()["id"])
    sub = Folder.objects.get(pk=c.post("/api/folders", {"parent": str(folder.id), "name": "Tax 2025"}, format="json").json()["id"])
    assert upload(c, folder, "Bank statement March.pdf").status_code in (200, 201)
    assert upload(c, sub, "Tax return.pdf").status_code in (200, 201)
    run_jobs()
    return folder, sub


def _protect(client, folder):
    r = client.post(f"/api/folders/{folder.id}/protection", {"protected": True}, format="json")
    assert r.status_code == 200, r.content
    return r.json()


def _titles(client, **query):
    return {d["title"] for d in client.get("/api/documents", query).json()["documents"]}


# ------------------------------------------------------------------ AC1: passkeys must verify the person

def test_ac_touch_only_key_cannot_confirm_identity_but_face_id_can(family, clients):
    """Re-confirmation, step-up and folder unlock require user verification (Face ID / fingerprint / PIN); the second
    step after a password still accepts a touch-only security key."""
    c = clients["mom"]
    touch = SoftAuthenticator(ORIGIN, RP, uv=False)
    register(c, touch)
    opts = c.post("/api/auth/reauth/passkey", {"step": "options"}, format="json").json()
    assert opts["userVerification"] == "required"
    r = c.post("/api/auth/reauth/passkey", {"credential": touch.assert_(opts)}, format="json")
    assert r.status_code == 400 and "verif" in r.json()["error"].lower()
    face = SoftAuthenticator(ORIGIN, RP, uv=True)
    register(clients["mom"], face)
    opts = c.post("/api/auth/reauth/passkey", {"step": "options"}, format="json").json()
    assert c.post("/api/auth/reauth/passkey", {"credential": face.assert_(opts)}, format="json").status_code == 200


# ------------------------------------------------------------------ AC2: protected folders

def test_ac_locked_folder_hides_content_everywhere(family, clients, finance):
    folder, sub = finance
    c = clients["mom"]
    data = _protect(c, folder)
    assert data["protected"] and data["locked"]
    tree = {f["id"]: f for f in c.get("/api/folders").json()["folders"]}
    assert tree[str(folder.id)]["locked"] and tree[str(folder.id)]["count"] == 0
    assert str(sub.id) not in tree  # sub-folder names are not listed either
    assert _titles(c, folder=str(folder.id)) == set()
    assert not {"Bank statement March", "Tax return"} & _titles(c)  # all documents
    assert not _titles(c, q="statement")  # search and snippets
    assert c.get("/api/search/autocomplete", {"q": "Bank"}).json()["suggestions"] == [] or \
        all("Bank" not in str(s) for s in c.get("/api/search/autocomplete", {"q": "Bank"}).json()["suggestions"])
    doc = Document.objects.get(title__startswith="Bank statement")
    for url in (f"/api/documents/{doc.id}", f"/api/documents/{doc.id}/preview", f"/api/documents/{doc.id}/download",
                f"/api/documents/{doc.id}/text", f"/api/documents/{doc.id}/thumbnail"):
        assert c.get(url).status_code == 404, url
    assert c.get(f"/api/folders/{sub.id}").status_code == 404
    # nothing can be uploaded or created inside while locked
    assert upload(c, folder, "new.pdf").status_code in (403, 404)
    assert c.post("/api/folders", {"parent": str(folder.id), "name": "X"}, format="json").status_code in (403, 404)


def test_ac_unlock_with_password_opens_it_on_this_device_only(family, clients, finance):
    folder, _sub = finance
    mom = family["mom"]
    c = clients["mom"]
    _protect(c, folder)
    assert c.post(f"/api/folders/{folder.id}/unlock", {"password": "wrong"}, format="json").status_code == 400
    r = c.post(f"/api/folders/{folder.id}/unlock", {"password": PASSWORD}, format="json")
    assert r.status_code == 200, r.content
    assert r.json()["minutes"] == 5 and not r.json()["folder"]["locked"]
    assert "Bank statement March" in _titles(c, folder=str(folder.id))
    tree = {f["name"] for f in c.get("/api/folders").json()["folders"]}
    assert "Tax 2025" in tree
    other_device = client_for(mom)  # the same person on another phone: still locked there
    assert _titles(other_device, folder=str(folder.id)) == set()
    assert AuditEvent.objects.filter(action="folder.unlock", target_id=str(folder.id)).exists()
    # lock again (the app does this when it goes to the background)
    assert c.post("/api/folders/lock", {}, format="json").json()["locked"] == 1
    assert _titles(c, folder=str(folder.id)) == set()


def test_ac_unlock_expires(family, clients, finance):
    folder, _ = finance
    c = clients["mom"]
    _protect(c, folder)
    c.post(f"/api/folders/{folder.id}/unlock", {"password": PASSWORD}, format="json")
    s = c.session
    s[protection.SESSION_KEY] = {str(folder.id): (timezone.now() - timedelta(seconds=1)).isoformat()}
    s.save()
    assert _titles(c, folder=str(folder.id)) == set()


def test_ac_unlock_with_face_id_passkey_requires_user_verification(family, clients, finance):
    folder, _ = finance
    c = clients["mom"]
    _protect(c, folder)
    touch = SoftAuthenticator(ORIGIN, RP, uv=False)
    register(c, touch)
    opts = c.post(f"/api/folders/{folder.id}/unlock", {"step": "options"}, format="json").json()
    assert opts["userVerification"] == "required"
    assert c.post(f"/api/folders/{folder.id}/unlock", {"credential": touch.assert_(opts)}, format="json").status_code == 400
    face = SoftAuthenticator(ORIGIN, RP, uv=True)
    register(c, face)
    opts = c.post(f"/api/folders/{folder.id}/unlock", {"step": "options"}, format="json").json()
    r = c.post(f"/api/folders/{folder.id}/unlock", {"credential": face.assert_(opts)}, format="json")
    assert r.status_code == 200 and not r.json()["folder"]["locked"]
    assert AuditEvent.objects.filter(action="folder.unlock", context__method="passkey").exists()


def test_ac_totp_accounts_need_the_code_with_the_password(family, clients, finance):
    from apps.accounts import services as S

    folder, _ = finance
    mom = family["mom"]
    _protect(clients["mom"], folder)
    mom.totp_enabled = True
    mom.save(update_fields=["totp_enabled"])
    c = client_for(mom)
    r = c.post(f"/api/folders/{folder.id}/unlock", {"password": PASSWORD}, format="json")
    assert r.status_code == 400 and r.json()["code"] == "totp_required"
    assert S  # verify_second_factor is exercised by test_auth; here only the gate matters


def test_ac_main_admin_is_locked_out_too_until_unlocking_audited_and_owner_told(family, clients, finance):
    folder, sub = finance
    _protect(clients["mom"], folder)
    dad = clients["dad"]
    tree = {f["id"]: f for f in dad.get("/api/folders").json()["folders"]}
    assert tree[str(folder.id)]["locked"] and str(sub.id) not in tree
    assert not {"Bank statement March", "Tax return"} & _titles(dad)
    r = dad.post(f"/api/folders/{folder.id}/unlock", {"password": PASSWORD}, format="json")
    assert r.status_code == 200
    assert "Bank statement March" in _titles(dad, folder=str(folder.id))
    ev = AuditEvent.objects.filter(action="folder.unlock", target_id=str(folder.id)).latest("id")
    assert ev.context.get("by_other") is True
    n = Notification.objects.filter(user=family["mom"], event="security.protected_folder_opened").first()
    assert n and "Finance" in n.title


def test_ac_people_without_access_cannot_unlock_or_protect(family, clients, finance):
    folder, _ = finance
    son = clients["son1"]
    assert son.post(f"/api/folders/{folder.id}/unlock", {"password": PASSWORD}, format="json").status_code == 404
    assert son.post(f"/api/folders/{folder.id}/protection", {"protected": True}, format="json").status_code == 404
    # a person's whole area cannot be locked
    root = personal_root(family["mom"])
    r = clients["mom"].post(f"/api/folders/{root.id}/protection", {"protected": True}, format="json")
    assert r.status_code == 403


def test_ac_removing_protection_needs_the_folder_unlocked(family, clients, finance):
    folder, _ = finance
    c = clients["mom"]
    _protect(c, folder)
    r = c.post(f"/api/folders/{folder.id}/protection", {"protected": False}, format="json")
    assert r.status_code == 403 and r.json()["code"] == "folder_locked"
    c.post(f"/api/folders/{folder.id}/unlock", {"password": PASSWORD}, format="json")
    r = c.post(f"/api/folders/{folder.id}/protection", {"protected": False}, format="json")
    assert r.status_code == 200 and not r.json()["protected"]
    assert "Bank statement March" in _titles(client_for(family["mom"]), folder=str(folder.id))


def test_ac_share_links_refused_and_existing_ones_stop(family, clients, finance):
    folder, _ = finance
    c = clients["mom"]
    doc = Document.objects.get(title__startswith="Bank statement")
    link = c.post(f"/api/documents/{doc.id}/shares", {"days": 7}, format="json")
    assert link.status_code == 201
    token = link.json()["url"].rstrip("/").rsplit("/", 1)[-1]
    from rest_framework.test import APIClient

    assert APIClient().get(f"/s/{token}").status_code == 200  # works before protection
    _protect(c, folder)
    c.post(f"/api/folders/{folder.id}/unlock", {"password": PASSWORD}, format="json")
    r = c.post(f"/api/documents/{doc.id}/shares", {"days": 7}, format="json")
    assert r.status_code == 400 and r.json()["code"] == "protected_folder"
    assert APIClient().get(f"/s/{token}").status_code in (403, 404, 410)
    assert APIClient().get(f"/s/{token}/file").status_code in (403, 404, 410)


def test_ac_offline_and_zip_export_never_include_protected_folders(family, clients, finance):
    folder, _ = finance
    c = clients["mom"]
    _protect(c, folder)
    c.post(f"/api/folders/{folder.id}/unlock", {"password": PASSWORD}, format="json")
    dev = c.post("/api/offline/devices", {"label": "Phone", "platform": "test"}, format="json").json()["device"]["id"]
    r = c.post("/api/offline/selections", {"device": dev, "folder": str(folder.id)}, format="json")
    assert r.status_code == 403 and r.json()["code"] == "protected_folder"
    # the person's whole area selected earlier: the sync leaves the protected folder out, even while it is unlocked
    root = personal_root(family["mom"])
    assert c.post("/api/offline/selections", {"device": dev, "folder": str(root.id)}, format="json").status_code == 201
    sync = c.post("/api/offline/sync", {"device": dev, "have": [], "report": {"items": 0}}, format="json").json()
    synced = {str(i.get("id") or i.get("document")) for i in sync["items"]}
    protected_ids = {str(d.id) for d in Document.objects.filter(folder__in=[folder, finance[1]])}
    assert protected_ids and not synced & protected_ids
    plan = c.get("/api/export/plan").json()
    assert plan["files"] == Document.objects.filter(owner=family["mom"], archived_at__isnull=True).exclude(id__in=protected_ids).count()


def test_ac_expiry_reminder_for_a_protected_document_is_generic(family, clients, finance):
    from apps.notify import expiry

    folder, _ = finance
    _protect(clients["mom"], folder)
    doc = Document.objects.get(title__startswith="Bank statement")
    today = date.today()
    doc.expiry_date = today + timedelta(days=10)
    doc.save(update_fields=["expiry_date"])
    expiry.run_expiry_scan(today)
    notes = list(Notification.objects.filter(event="expiry.reminder", data__context__document_id=str(doc.id))) or \
        list(Notification.objects.filter(event="expiry.reminder"))
    assert notes, "a reminder is still sent"
    for n in notes:
        blob = f"{n.title} {n.body} {n.data}"
        assert "Bank statement" not in blob and "Finance" not in blob
        assert "protected folder" in n.title


def test_ac_settings_default_unlock_minutes():
    assert config.get("documents.protected_unlock_minutes") == 5


# ------------------------------------------------------------------ AC3: app lock

def _age_session(client, minutes):
    from apps.accounts import applock

    s = client.session
    s[applock.SEEN] = (timezone.now() - timedelta(minutes=minutes)).isoformat()
    s.save()


def test_ac_app_lock_off_by_default_never_locks(family, clients):
    c = clients["mom"]
    _age_session(c, 600)
    assert c.get("/api/folders").status_code == 200
    assert c.get("/api/session").json()["app_lock"] == {"mode": "off", "minutes": 5, "applies": False, "locked": False}


def test_ac_app_lock_locks_after_background_and_unlocks_with_password(family, clients):
    mom = family["mom"]
    config.set_user(mom, "me.app_lock", "all")
    c = clients["mom"]
    assert c.get("/api/folders").status_code == 200  # used just now: open
    _age_session(c, 6)
    r = c.get("/api/folders")
    assert r.status_code == 423 and r.json()["code"] == "app_locked"
    for url in ("/api/documents", "/api/dashboard", "/api/settings", "/api/me/passkeys"):
        assert c.get(url).status_code == 423, url
    # the lock screen and the shell keep working; nothing about documents
    s = c.get("/api/session").json()
    assert s["app_lock"]["locked"] and s["user"]["username"] == "mom"
    assert c.post("/api/auth/applock", {"password": "nope"}, format="json").status_code == 400
    assert c.get("/api/folders").status_code == 423
    assert c.post("/api/auth/applock", {"password": PASSWORD}, format="json").json() == {"locked": False}
    assert c.get("/api/folders").status_code == 200
    assert AuditEvent.objects.filter(action="auth.app_unlock", outcome="success").exists() or \
        AuditEvent.objects.filter(action="auth.app_unlock").exclude(outcome="failure").exists()


def test_ac_app_lock_presence_keeps_a_visible_app_open_background_polls_do_not(family, clients):
    mom = family["mom"]
    config.set_user(mom, "me.app_lock", "all")
    config.set_user(mom, "me.app_lock_minutes", 2)
    c = clients["mom"]
    _age_session(c, 1)
    # background polling (notifications) does not count; the visible app's presence ping does
    c.get("/api/notifications", HTTP_X_PD_BACKGROUND="1")
    _age_session(c, 1.5)
    assert c.get("/api/auth/applock", HTTP_X_PD_BACKGROUND="1", HTTP_X_PD_PRESENCE="1").json()["locked"] is False
    from apps.accounts import applock

    seen = c.session[applock.SEEN]
    assert timezone.now() - __import__("datetime").datetime.fromisoformat(seen) < timedelta(seconds=5)
    _age_session(c, 3)
    assert c.get("/api/auth/applock", HTTP_X_PD_BACKGROUND="1").json()["locked"] is True


def test_ac_installed_only_mode_ignores_browser_tabs(family, clients):
    mom = family["mom"]
    config.set_user(mom, "me.app_lock", "installed")
    tab, app = clients["mom"], client_for(mom)
    app.get("/api/session", HTTP_X_PD_DISPLAY="standalone")
    _age_session(tab, 30)
    _age_session(app, 30)
    assert tab.get("/api/folders").status_code == 200
    assert app.get("/api/folders").status_code == 423


def test_ac_app_unlock_with_face_id_requires_user_verification(family, clients):
    mom = family["mom"]
    c = clients["mom"]
    touch, face = SoftAuthenticator(ORIGIN, RP, uv=False), SoftAuthenticator(ORIGIN, RP, uv=True)
    register(c, touch)
    register(c, face)
    config.set_user(mom, "me.app_lock", "all")
    _age_session(c, 60)
    assert c.get("/api/folders").status_code == 423
    opts = c.post("/api/auth/applock", {"step": "options"}, format="json").json()
    assert opts["userVerification"] == "required"
    assert c.post("/api/auth/applock", {"credential": touch.assert_(opts)}, format="json").status_code == 400
    opts = c.post("/api/auth/applock", {"step": "options"}, format="json").json()
    assert c.post("/api/auth/applock", {"credential": face.assert_(opts)}, format="json").status_code == 200
    assert c.get("/api/folders").status_code == 200


def test_ac_sign_out_works_while_locked(family, clients):
    mom = family["mom"]
    config.set_user(mom, "me.app_lock", "all")
    c = clients["mom"]
    _age_session(c, 60)
    assert c.get("/api/folders").status_code == 423
    assert c.post("/api/auth/logout", {}, format="json").status_code in (200, 204)
    assert c.get("/api/session").json()["user"] is None


# ------------------------------------------------------------------ AC4: protected folders offline (sealed copies)

def _enroll(client, device, auth):
    opts = client.post(f"/api/offline/devices/{device}/protected", {"step": "options"}, format="json").json()
    assert opts["userVerification"] == "required"
    return client.post(f"/api/offline/devices/{device}/protected", {"credential": auth.assert_(opts)}, format="json")


def _sync(client, device, have=()):
    held = [{"document": d, "version": "x", "text": None} for d in have]
    r = client.post("/api/offline/sync", {"device": device, "have": held, "report": {"items": len(held)}}, format="json")
    assert r.status_code == 200, r.content
    return r.json()


def test_ac_sealed_offline_copies_of_a_protected_folder(family, clients, finance):
    folder, sub = finance
    c = clients["mom"]
    face = SoftAuthenticator(ORIGIN, RP, uv=True)
    register(c, face)
    _protect(c, folder)
    dev = c.post("/api/offline/devices", {"label": "Phone", "platform": "test"}, format="json").json()["device"]["id"]
    # not set up: refused
    assert c.post("/api/offline/selections", {"device": dev, "folder": str(folder.id)}, format="json").json()["code"] == "protected_folder"
    # a touch-only key cannot set it up; Face ID can
    touch = SoftAuthenticator(ORIGIN, RP, uv=False)
    register(c, touch)
    assert _enroll(c, dev, touch).status_code == 400
    r = _enroll(c, dev, face)
    assert r.status_code == 200 and r.json()["protected_offline"] and r.json()["protected_credential_id"]
    assert c.post("/api/offline/selections", {"device": dev, "folder": str(folder.id)}, format="json").status_code == 201
    ids = {str(d.id) for d in Document.objects.filter(folder__in=[folder, sub])}
    # locked: nothing to download, no titles
    s = _sync(c, dev)
    assert s["items"] == [] and s["keep"] == [] and "Bank statement" not in str(s)
    # unlocked: the documents come, marked protected, without cached text
    c.post(f"/api/folders/{folder.id}/unlock", {"password": PASSWORD}, format="json")
    s = _sync(c, dev)
    got = {i["document"]: i for i in s["items"]}
    assert set(got) == ids and all(i["protected"] and i["protected_root"] == str(folder.id) and i["text"] is None for i in got.values())
    # locked again: the device keeps what it holds, learns no titles, removes nothing
    c.post("/api/folders/lock", {}, format="json")
    s = _sync(c, dev, have=ids)
    assert s["items"] == [] and set(s["keep"]) == ids and s["remove"] == [] and "Bank statement" not in str(s["selections"])
    # another device of the same person that is not set up never receives them
    dev2 = c.post("/api/offline/devices", {"label": "Laptop", "platform": "test"}, format="json").json()["device"]["id"]
    root = personal_root(family["mom"])
    c.post("/api/offline/selections", {"device": dev2, "folder": str(root.id)}, format="json")
    c.post(f"/api/folders/{folder.id}/unlock", {"password": PASSWORD}, format="json")
    assert not ids & {i["document"] for i in _sync(c, dev2)["items"]}
    # turning it off removes the protected selection; its copies leave at the next sync
    assert c.delete(f"/api/offline/devices/{dev}/protected").json()["protected_offline"] is False
    s = _sync(c, dev, have=ids)
    assert set(s["remove"]) == ids and s["keep"] == []


def test_ac_removing_the_passkey_ends_sealed_offline_copies(family, clients, finance):
    from apps.accounts.models import WebAuthnCredential

    folder, sub = finance
    c = clients["mom"]
    face = SoftAuthenticator(ORIGIN, RP, uv=True)
    register(c, face)
    _protect(c, folder)
    dev = c.post("/api/offline/devices", {"label": "Phone", "platform": "test"}, format="json").json()["device"]["id"]
    _enroll(c, dev, face)
    c.post("/api/offline/selections", {"device": dev, "folder": str(folder.id)}, format="json")
    ids = {str(d.id) for d in Document.objects.filter(folder__in=[folder, sub])}
    WebAuthnCredential.objects.filter(user=family["mom"]).update(revoked_at=timezone.now())
    s = _sync(c, dev, have=ids)
    assert s["protected_offline"] is False and set(s["remove"]) == ids


def test_ac_device_passkey_is_the_only_one_requested(family, clients, finance):
    """With passkeys in two managers (iCloud Keychain and Bitwarden), the phone sends the one it used last and only
    that one is requested — iOS then goes straight to Face ID instead of asking which passkey to use."""
    from soft_authenticator import b64u

    folder, _ = finance
    c = clients["mom"]
    icloud, bitwarden = SoftAuthenticator(ORIGIN, RP), SoftAuthenticator(ORIGIN, RP)
    register(c, icloud)
    register(c, bitwarden)
    _protect(c, folder)
    mine = b64u(icloud.cred_id)
    for url in (f"/api/folders/{folder.id}/unlock", "/api/auth/applock", "/api/auth/reauth/passkey"):
        both = c.post(url, {"step": "options"}, format="json").json()["allowCredentials"]
        assert len(both) == 2, url
        one = c.post(url, {"step": "options"}, format="json", HTTP_X_PD_PASSKEY=mine).json()["allowCredentials"]
        assert [x["id"] for x in one] == [mine], url
        # an id that is not one of this account's passkeys (removed, or another person's) is ignored
        assert len(c.post(url, {"step": "options"}, format="json", HTTP_X_PD_PASSKEY="bm90LWEtcGFzc2tleQ").json()["allowCredentials"]) == 2
    # and the requested passkey unlocks
    opts = c.post(f"/api/folders/{folder.id}/unlock", {"step": "options"}, format="json", HTTP_X_PD_PASSKEY=mine).json()
    assert c.post(f"/api/folders/{folder.id}/unlock", {"credential": icloud.assert_(opts)}, format="json").status_code == 200
    # passwordless sign-in is not narrowed: a shared tablet lists everyone's passkeys
    from rest_framework.test import APIClient

    config.set_value("auth.passkey_mode", "passwordless")
    r = APIClient().post("/api/auth/passkey/options", {"purpose": "passwordless"}, format="json", HTTP_X_PD_PASSKEY=mine)
    assert r.status_code != 200 or not r.json().get("allowCredentials")


def test_ad_remembered_account_asks_for_its_own_passkeys_only(family, clients):
    """The sign-in page lists accounts this browser remembers; Continue with Passkey for one of them sends that
    account's passkey ids, and only those are requested. The session tells the signed-in person their ids."""
    from rest_framework.test import APIClient
    from soft_authenticator import b64u

    mom_a, mom_b, dad_a = SoftAuthenticator(ORIGIN, RP), SoftAuthenticator(ORIGIN, RP), SoftAuthenticator(ORIGIN, RP)
    register(clients["mom"], mom_a)
    register(clients["mom"], mom_b)
    register(clients["dad"], dad_a)
    ids = clients["mom"].get("/api/session").json()["user"]["passkey_ids"]
    assert set(ids) == {b64u(mom_a.cred_id), b64u(mom_b.cred_id)}
    config.set_value("auth.passkey_mode", "passwordless")
    anon = APIClient()
    every = anon.post("/api/auth/passkey/options", {"purpose": "passwordless"}, format="json").json()
    assert not every.get("allowCredentials")  # a fresh device: any passkey (shared family tablet)
    mine = anon.post("/api/auth/passkey/options", {"purpose": "passwordless", "credentials": ids}, format="json").json()
    assert {c["id"] for c in mine["allowCredentials"]} == set(ids)
    # removed / unknown ids fall back to every passkey
    gone = anon.post("/api/auth/passkey/options", {"purpose": "passwordless", "credentials": ["bm9wZQ"]}, format="json").json()
    assert not gone.get("allowCredentials")
    # this device's own passkey among them: just that one
    one = anon.post("/api/auth/passkey/options", {"purpose": "passwordless", "credentials": ids}, format="json",
                    HTTP_X_PD_PASSKEY=b64u(mom_b.cred_id)).json()
    assert [c["id"] for c in one["allowCredentials"]] == [b64u(mom_b.cred_id)]
    # and the requested passkey signs mom in
    r = anon.post("/api/auth/passkey/verify", {"purpose": "passwordless", "credential": mom_b.assert_(one)}, format="json")
    assert r.status_code == 200, r.content
    assert anon.get("/api/session").json()["user"]["username"] == "mom"
