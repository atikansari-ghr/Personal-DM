"""Notification event definitions (no imports from the rest of the app, so the settings registry can use them)."""
from __future__ import annotations

from dataclasses import dataclass

CHANNELS = ("in_app", "email", "telegram", "push", "discord", "whatsapp")
EXTERNAL = ("email", "telegram", "push", "discord", "whatsapp")
CHANNEL_LABELS = {"in_app": "In-app", "email": "Email", "telegram": "Telegram", "push": "Push", "discord": "Discord",
                  "whatsapp": "WhatsApp Personal"}
# Routing categories (Change Set T): the per-person routing matrix, fallback chains, quiet hours and digests work on
# these. Every event belongs to exactly one.
ROUTE_CATEGORIES = {
    "documents": "Documents & expiry", "sharing": "Sharing & new documents", "security": "Security & sign-in",
    "backup": "Backup & recovery", "ocr": "OCR & processing", "antivirus": "Antivirus", "system": "System & updates",
    "storage": "Storage", "admin": "Import & administration", "calendar": "Calendar reminders",
}
DIGEST_CHOICES = ("immediate", "daily", "weekly")
CATEGORIES = ("documents", "expiry", "ocr", "security", "system", "sharing", "backup")
SEVERITIES = ("critical", "warning", "success", "info")


@dataclass(frozen=True)
class Event:
    key: str
    label: str
    description: str
    group: str  # security | documents | system
    admins_only: bool = False
    default_critical: bool = False
    default_channels: tuple = ("in_app",)
    always_critical: bool = False  # cannot be removed from the critical list (antivirus and security-health events)
    category: str = "system"  # documents | expiry | ocr | security | system | sharing
    severity: str = "info"  # default; a call may raise it (critical events are never shown below "warning")
    icon: str = "info"  # semantic icon key (apps.notify.icons)
    mandatory: tuple = ()  # protected security warnings: always shown, a template cannot remove or change them


NOT_YOU = "If this was not you, change your password and sign out other devices in My account → Password & security, and tell the family administrator."
NO_SECRETS = "This message never contains a password, code or reset token, and the administrators will never ask you for one."

EVENTS: dict[str, Event] = {e.key: e for e in [
    # passwords (Change Set P)
    Event("security.password_reset_requested", "Password reset requested", "A password reset link was sent to your email address (by you or an administrator).", "security", default_critical=True, default_channels=("in_app", "email"), category="security", severity="warning", icon="key",
          mandatory=("If you did not ask for a password reset, ignore the link — your password stays the same — and tell the family administrator.", "The reset link works once and expires soon. Never forward it.")),
    Event("security.password_admin_reset", "Administrator reset your password", "An administrator started a password reset for your account.", "security", default_critical=True, default_channels=("in_app", "email"), category="security", severity="warning", icon="shield",
          mandatory=("If you did not expect this, contact the family administrator.", NO_SECRETS)),
    Event("security.temporary_password", "Temporary password issued", "An administrator reset your password and gave you a temporary password through a secure channel.", "security", default_critical=True, default_channels=("in_app", "email"), category="security", severity="warning", icon="key",
          mandatory=("The temporary password is never sent in this message. You must choose a new password when you next sign in.", "Your other devices were signed out. If you did not expect this, contact the family administrator immediately.")),
    Event("security.password_changed", "Password reset completed", "The password of your account was changed or reset.", "security", default_critical=True, default_channels=("in_app", "email"), category="security", severity="success", icon="success",
          mandatory=("If you did not change your password, contact the family administrator immediately.",)),
    Event("security.account_locked", "Account locked", "Sign-in to an account was paused after repeated failed attempts.", "security", default_critical=True, default_channels=("in_app", "email"), category="security", severity="critical", icon="alarm",
          mandatory=("Sign-in for this account is paused for a few minutes after repeated failed attempts. If this was not you, someone may be guessing the password: change it and turn on a passkey or authenticator app.",)),
    # account security (the person concerned; administrators too for admin actions)
    Event("security.passkey_added", "New passkey registered", "A passkey was added to your account.", "security", default_critical=True, category="security", severity="warning", icon="key", mandatory=(NOT_YOU,)),
    Event("security.passkey_removed", "Passkey removed", "A passkey was removed from your account.", "security", default_critical=True, category="security", severity="warning", icon="key", mandatory=(NOT_YOU,)),
    Event("security.totp_enabled", "Authenticator app turned on", "Two-step verification with an authenticator app was set up.", "security", default_critical=True, category="security", severity="info", icon="key", mandatory=(NOT_YOU,)),
    Event("security.totp_disabled", "Authenticator app turned off", "Two-step verification with an authenticator app was turned off.", "security", default_critical=True, category="security", severity="warning", icon="key", mandatory=(NOT_YOU,)),
    Event("security.recovery_codes", "Recovery codes regenerated", "New recovery codes were created; the old ones stopped working.", "security", default_critical=True, category="security", severity="warning", icon="key", mandatory=(NOT_YOU,)),
    Event("security.passwordless", "Passwordless sign-in changed", "Signing in with a passkey alone was turned on or off.", "security", default_critical=True, category="security", severity="warning", icon="key", mandatory=(NOT_YOU,)),
    # protected folders (Change Set AC)
    Event("security.protected_folder_opened", "Protected folder opened by someone else", "Someone else (for example the main administrator) unlocked one of your protected folders.", "security", default_critical=True, default_channels=("in_app", "email"), category="security", severity="warning", icon="shield",
          mandatory=("Every unlock of a protected folder is recorded in the audit log. If you did not expect this, talk to the person or the family administrator.",)),
    Event("security.protected_folder_changed", "Folder protection changed", "Protection was turned on or off for one of your folders by someone else.", "security", default_critical=True, category="security", severity="warning", icon="shield", mandatory=(NOT_YOU,)),
    Event("security.admin_recovery", "Two-step verification reset", "An administrator (or the server console) reset two-step verification.", "security", default_critical=True, category="security", severity="critical", icon="shield", mandatory=(NOT_YOU,)),
    Event("security.new_country", "Unusual sign-in (new country)", "Your account signed in from a country it never used before.", "security", default_critical=True, category="security", severity="warning", icon="globe_location", mandatory=(NOT_YOU,)),
    Event("security.new_ip", "Sign-in from a new address", "Your account signed in from a new IP address.", "security", default_channels=("in_app",), category="security", severity="info", icon="globe_location", mandatory=(NOT_YOU,)),
    Event("security.risky_signin", "Unusual sign-in", "A sign-in with high risk signals (for example an impossible change of location). Informational: GeoIP never blocks a sign-in by itself.", "security", default_critical=True, category="security", severity="warning", icon="alarm", mandatory=(NOT_YOU,)),
    Event("security.device_unrecognized", "Device marked Unrecognized", "A device was marked Unrecognized: its sessions ended and it is no longer trusted.", "security", default_critical=True, category="security", severity="warning", icon="device",
          mandatory=("Review your recent sign-ins, passkeys and linked sign-in methods. Change your password if you suspect someone else used your account.",)),
    Event("account.login", "New sign-in", "Each successful sign-in to your account, with device, address and country.", "security", default_channels=(), category="security", severity="info", icon="key", mandatory=(NOT_YOU,)),
    # administrators
    Event("security.failed_logins", "Repeated failed sign-ins", "Repeated failures and automatic temporary blocks.", "security", admins_only=True, default_critical=True, category="security", severity="critical", icon="alarm"),
    Event("security.authentik", "authentik account linked or removed", "Your account was linked to authentik, or a link was removed.", "security", default_critical=True, category="security", severity="warning", icon="key",
          mandatory=("If you did not link or remove this sign-in, remove the link in My account and contact the family administrator.",)),
    Event("security.google", "Google account linked or removed", "Your account was linked to a Google account, or the link was removed.", "security", default_critical=True, category="security", severity="warning", icon="key",
          mandatory=("If you did not link or remove this sign-in, remove the link in My account and contact the family administrator.",)),
    Event("security.policy_exception", "Sign-in via temporary country access", "A sign-in only possible because of a travel exception.", "security", admins_only=True, default_critical=True, category="security", severity="warning", icon="globe_location"),
    Event("security.policy_change", "Access policy changes", "Country policy, trusted/blocked IPs and temporary access created, changed or expired.", "security", admins_only=True, default_critical=True, category="security", severity="warning", icon="shield"),
    Event("security.auth_policy", "Authentication policy changes", "Changes to sign-in, two-step verification and passkey settings.", "security", admins_only=True, default_critical=True, category="security", severity="warning", icon="shield"),
    Event("security.health", "GeoIP / traffic report problems", "A GeoIP update or traffic report failed.", "system", admins_only=True, default_channels=("in_app", "email"), category="system", severity="warning", icon="warning"),
    # antivirus and security operations: always critical, administrators only
    Event("antivirus.threat", "Malware detected and quarantined", "ClamAV detected a threat in an uploaded file; it was quarantined.", "security", admins_only=True, default_critical=True, always_critical=True, category="security", severity="critical", icon="alarm"),
    Event("antivirus.released", "Quarantined file released", "The main administrator released a file from quarantine.", "security", admins_only=True, default_critical=True, always_critical=True, category="security", severity="critical", icon="shield"),
    Event("antivirus.unavailable", "Antivirus unavailable or scan failed", "ClamAV could not be reached or a scan failed; files stay usable but are marked Not scanned.", "security", admins_only=True, default_critical=True, always_critical=True, category="security", severity="critical", icon="alarm"),
    Event("antivirus.definitions", "Antivirus definitions stale or update failed", "Virus signatures are out of date or the signature update failed.", "security", admins_only=True, default_critical=True, always_critical=True, category="security", severity="warning", icon="shield"),
    Event("security.operations", "Security operations", "OS security updates, reboots, security-test results with Critical/High findings, storage warnings and log purges.", "security", admins_only=True, default_critical=True, category="system", severity="warning", icon="system"),
    Event("backup.failed", "Backup failed", "A scheduled, manual or safety backup did not produce any usable copy.", "system", admins_only=True, default_critical=True, always_critical=True, category="backup", severity="critical", icon="backup"),
    # Backup & Recovery (Change Set T): main administrator only - backups hold every family member's data
    Event("backup.succeeded", "Backup completed", "A recovery point was created and verified on every destination.", "system", admins_only=True, default_channels=("in_app",), category="backup", severity="success", icon="backup"),
    Event("backup.partial", "Backup partly failed", "A recovery point is stored and verified on some destinations, but not all.", "system", admins_only=True, default_critical=True, category="backup", severity="warning", icon="backup"),
    Event("backup.verification", "Backup verification warning or failure", "Deep verification found a problem in a stored backup copy.", "system", admins_only=True, default_critical=True, always_critical=True, category="backup", severity="critical", icon="backup"),
    Event("backup.destination", "Backup destination problem", "A destination is unavailable, needs authorisation again, or is out of space.", "system", admins_only=True, default_critical=True, category="backup", severity="warning", icon="storage"),
    Event("backup.retention", "Backup retention cleanup", "Expired recovery points were removed by the retention policy (or could not be removed).", "system", admins_only=True, default_channels=("in_app",), category="backup", severity="info", icon="backup"),
    Event("backup.pre_change", "Safety backup before a change", "A verified safety backup was made before a high-risk operation.", "system", admins_only=True, default_channels=("in_app",), category="backup", severity="success", icon="backup"),
    Event("backup.pre_change_blocked", "High-risk operation blocked", "A safety backup could not be verified, so the high-risk operation was blocked.", "system", admins_only=True, default_critical=True, always_critical=True, category="backup", severity="critical", icon="alarm"),
    Event("backup.config_changed", "Backup configuration changed", "A backup policy or destination was created, changed or removed.", "system", admins_only=True, default_critical=True, category="backup", severity="warning", icon="system"),
    Event("backup.deleted", "Backup deleted manually", "The main administrator deleted a recovery point (and its dependents).", "security", admins_only=True, default_critical=True, always_critical=True, category="backup", severity="critical", icon="alarm",
          mandatory=("If you did not delete this backup, change your password, review sessions and passkeys, and check the remaining recovery points now.",)),
    Event("backup.downloaded", "Encrypted backup downloaded", "A complete encrypted backup package was downloaded from the web interface.", "security", admins_only=True, default_critical=True, always_critical=True, category="backup", severity="warning", icon="backup",
          mandatory=("If you did not download this backup, change your password and review your sessions immediately.",)),
    Event("recovery.key_revealed", "Backup Recovery Key revealed", "The Backup Recovery Key was shown or copied after step-up authentication.", "security", admins_only=True, default_critical=True, always_critical=True, category="backup", severity="critical", icon="key",
          mandatory=("The key itself is never sent in a notification.", "If you did not reveal the key, rotate the Recovery Key and change your password now.")),
    Event("recovery.key_rotated", "Backup Recovery Key rotated", "A new Recovery Key generation was created and retained backups were re-encrypted.", "security", admins_only=True, default_critical=True, always_critical=True, category="backup", severity="warning", icon="key",
          mandatory=("Export a new Emergency Recovery Package: the previous one is now outdated.",)),
    Event("recovery.emergency", "Emergency Recovery Package", "An Emergency Recovery Package was exported, or the exported package is outdated.", "security", admins_only=True, default_critical=True, category="backup", severity="warning", icon="key"),
    Event("recovery.restore", "Restore started, completed or failed", "A restore from a backup ran (version, document, folder, user or full system).", "system", default_channels=("in_app", "email"), category="backup", severity="info", icon="backup"),
    Event("recovery.full", "Full system recovery", "The whole application was restored from a recovery point.", "security", admins_only=True, default_critical=True, always_critical=True, category="backup", severity="critical", icon="backup"),
    Event("recovery.compromise", "Compromise recovery performed", "The system was recovered in Compromise/Cyberattack mode: sessions and device trust were reset.", "security", admins_only=True, default_critical=True, always_critical=True, category="backup", severity="critical", icon="alarm",
          mandatory=("A security review is required: open the Recovery & Security Report and complete the follow-up actions.",)),
    Event("recovery.validation", "Recovery validation result", "Automated recovery validation restored a backup into the isolated environment (or failed).", "system", admins_only=True, default_channels=("in_app", "email"), category="backup", severity="info", icon="backup"),
    # WhatsApp Personal (Change Set V): told through other channels, never through WhatsApp itself
    Event("whatsapp.relink_required", "WhatsApp Personal needs to be linked again", "WhatsApp ended your linked device (for example after logging out on the phone); link it again to receive notifications there.", "system", default_critical=True, default_channels=("in_app", "email"), category="system", severity="warning", icon="warning"),
    Event("whatsapp.incompatible", "WhatsApp bridge incompatible", "The WhatsApp Personal bridge reports a protocol or version incompatibility; WhatsApp delivery is paused and fallback channels are used.", "system", admins_only=True, default_critical=True, default_channels=("in_app", "email"), category="system", severity="warning", icon="warning"),
    # WebGUI maintenance (Change Set AB): summaries and a deep link only; full logs never travel in a notification
    Event("maintenance.upgrade_completed", "Upgrade completed", "An application upgrade started from Admin Settings → System → Maintenance & Operations finished and passed its health checks.", "system", admins_only=True, default_channels=("in_app", "email"), category="system", severity="success", icon="success"),
    Event("maintenance.upgrade_failed", "Upgrade failed", "An application upgrade failed; the existing version remains operational, or recovery is required.", "system", admins_only=True, default_critical=True, always_critical=True, default_channels=("in_app", "email"), category="system", severity="critical", icon="failure"),
    Event("maintenance.recovery_required", "Recovery required", "A maintenance operation left the application in a state that needs recovery (restore or rollback).", "system", admins_only=True, default_critical=True, always_critical=True, default_channels=("in_app", "email"), category="system", severity="critical", icon="alarm",
          mandatory=("Open Admin Settings → System → Maintenance & Operations for the failed step, the backup reference and the Recovery Guide.",)),
    Event("maintenance.rollback", "Rollback result", "An automatic or requested rollback finished; the result says whether the previous version was verified healthy.", "system", admins_only=True, default_critical=True, default_channels=("in_app", "email"), category="system", severity="warning", icon="system"),
    Event("maintenance.repair_failed", "Repair failed", "A repair started from Maintenance & Operations failed or only partly succeeded.", "system", admins_only=True, default_critical=True, default_channels=("in_app", "email"), category="system", severity="warning", icon="failure"),
    Event("maintenance.doctor_critical", "Critical Doctor finding", "Doctor found a critical problem (database, storage, backup or security).", "system", admins_only=True, default_critical=True, default_channels=("in_app", "email"), category="system", severity="critical", icon="alarm"),
    Event("security.session_terminated", "Session terminated by an administrator", "The main administrator ended one of your sessions; that device must sign in again.", "security", default_critical=True, default_channels=("in_app", "email"), category="security", severity="warning", icon="device",
          mandatory=(NOT_YOU,)),
    Event("security.session_high_risk", "High-risk session", "A session from an untrusted or high-risk location is active.", "security", admins_only=True, default_critical=True, default_channels=("in_app",), category="security", severity="warning", icon="shield"),
    Event("integrity.failed", "Integrity problems", "The storage integrity check found missing or changed files.", "system", admins_only=True, default_critical=True, category="system", severity="critical", icon="storage"),
    # documents
    Event("expiry.reminder", "Expiry reminders", "Reminders before a confirmed expiry date (90/60/30/7/0 days by default).", "documents", category="expiry", severity="warning", icon="calendar"),
    Event("calendar.reminder", "Calendar reminders", "Reminders before birthdays, days off and your own calendar entries (chosen per calendar or entry).", "documents", default_channels=("in_app", "email"), category="expiry", severity="info", icon="calendar"),
    Event("document.added", "Documents added", "Documents added to your folders by someone else or by an import (one summary per action).", "documents", default_channels=("in_app", "email"), category="documents", severity="success", icon="upload"),
    Event("document.archived", "Documents archived or deleted", "Your documents were archived (restorable) or permanently deleted by someone else.", "documents", default_channels=("in_app", "email"), category="documents", severity="info", icon="document"),
    Event("document.shared", "Access given to you", "Someone gave you access to a folder or document.", "documents", default_channels=("in_app", "email"), category="sharing", severity="info", icon="user"),
    Event("document.changed", "Your documents changed by someone else", "Someone else moved, restored, re-typed or confirmed the details of your documents.", "documents", default_channels=("in_app",), category="documents", severity="info", icon="document"),
    Event("import.finished", "Import finished", "A folder import finished (summary with a link to the report).", "documents", default_channels=("in_app", "email"), category="documents", severity="success", icon="folder"),
    Event("processing.completed", "OCR / processing finished", "A document you uploaded is processed and searchable.", "documents", default_channels=(), category="ocr", severity="success", icon="scan"),
    Event("processing.failed", "OCR / processing failed", "A document you uploaded could not be processed (the original is safe).", "documents", default_channels=("in_app", "email"), category="ocr", severity="warning", icon="failure"),
]}

DEFAULT_CRITICAL = [k for k, e in EVENTS.items() if e.default_critical]
LABELS = {k: e.label for k, e in EVENTS.items()}


_ROUTE_OVERRIDES = {"document.added": "sharing", "document.shared": "sharing", "import.finished": "admin",
                    "integrity.failed": "storage", "security.operations": "system", "security.health": "system",
                    "security.policy_change": "admin", "security.auth_policy": "admin",
                    "calendar.reminder": "calendar"}


def route_of(key: str) -> str:
    """Routing category of an event."""
    if key in _ROUTE_OVERRIDES:
        return _ROUTE_OVERRIDES[key]
    if key.startswith("antivirus."):
        return "antivirus"
    if key.startswith(("backup.", "recovery.")):
        return "backup"
    ev = EVENTS.get(key)
    cat = ev.category if ev else "system"
    return {"expiry": "documents", "documents": "documents", "sharing": "sharing", "ocr": "ocr", "security": "security",
            "backup": "backup"}.get(cat, "system")
