<!-- audience: main_admin -->
# Settings overview

Every setting shows a description, default, allowed values, who can change it, and what changing it does. The full generated list is in `docs/SETTINGS_REFERENCE.md`.

## Personal and Admin Settings menus {#menus}

Administrators (the main administrator, the Administrator role and delegated family managers) see a **Personal | Admin Settings** switch at the top of the sidebar. **Personal** lists your own pages (Overview, Folders, Shared with me, OCR review, Offline access, Recovery, Notifications, Archive, Ask AI, saved views, **My account**, Help & Guides). **Admin Settings** lists the administration pages in groups; a group with several sections shows them as highlighted sub-tabs at the top of the page. The current page is highlighted in the menu and in the sub-tabs. Opening an administration page or link selects Admin Settings on its own, and each menu remembers the last page you used, so switching back returns you there. Family members see only the Personal menu.

| Admin Settings item | Sub-tabs (sections below) |
|---|---|
| General | General · Overview & sign-in |
| Family & Users | Family & access (labelled **Users** for the Administrator role) |
| Security & Access | Security · Authentication · Connections |
| Documents & OCR | Documents & folders · OCR & processing · AI |
| Activity & Health | Health & audit log · Login audit · Sign-in map & Trusted Zones · Traffic analytics · Performance |
| Notifications | Notifications |
| Backup & Recovery | Backup & Recovery |
| Offline & PWA | Offline & PWA |
| System | System |

Each person sees only the items and sub-tabs their role allows (the Administrator role: Users, Security, Performance and System). Page addresses are unchanged (`/settings/<section>`), so existing links and bookmarks still work. Paths in this documentation read **Admin Settings → group → sub-tab**, for example **Admin Settings → Security & Access → Authentication**.

## Searching settings {#search}

On any Settings or My account page the search box at the top reads **Search settings…** and finds settings, cards and
tabs by name or description. Each result shows where it lives (for example **General › Overview & sign-in**); choose
one to open that page at the right place. The **Settings** chip, or **Tab** while the results are open, switches the
box to **Documents** to search your documents instead; outside Settings the box always searches documents. You only
find the settings your role can open.

![Search settings with results and their paths](../images/screenshots/settings-search.png)

## General {#general}

Application name, installation timezone (used for reminders), date display format, and the installation identity used in backup names.

## Family & access {#family}

Members (add, deactivate; documents are never deleted), groups and heads, delegation. Folder permissions are managed on each folder (**Who has access**). See [Extended family](extended-family.md).

## Documents & folders {#documents}

Stored filename template, upload size limit, blocked extensions, emoji suggestions, approved server import folders, document types, tags, issuers and custom fields.

**Document types** (main administrator): the list of types with document counts; add (from a standard template or a copy of another type), edit name, icon, description, expiry awareness and per-type reminder days; archive, restore, or delete an unused type (or move its documents first); the template editor (fields, field types, roles, required, OCR/AI, searchable, format, order, preview); and **Review untyped documents**. See [document types](document-types.md#manage).

## OCR & processing {#processing}

**OCR engines** card (PaddleOCR PP-OCRv5 health, real-inference self-test, language profiles, Tesseract Legacy status, queue); default OCR engine and Tesseract fallback, offered language profiles and the default profile, PaddleOCR model, CPU threads, memory limit, orientation / text-line orientation / unwarping (see [OCR engines](ocr-engines.md)); OCR on/off, the OCR policy per document type (Disabled, Manual, Automatic; languages, expected fields, AI permission; kept in sync with each template's *OCR / Local AI may suggest* flags), untyped documents, OCR languages offered, concurrency, timeouts, size, page, queue and attempt limits, **Pause OCR queue**, **Existing OCR data** (inventory, bulk actions with preview, orphan analysis and cleanup), **Test OCR / Compare engines**, and the processing queue with retry. See [selective OCR](ocr-corrections.md#selective).

## Overview & sign-in {#overview}

Administrators only: holiday countries and corrections, Hijri date adjustment, the weather provider (off by default), and the sign-in page design, wallpaper, title, tagline and logo. See [Overview](overview.md) and [sign-in page designs](login-designs.md).

## Notifications and connections {#notifications}

Reminder days and time, recipients, default and required channels for reminders, **critical notifications** and their channels, **Notification Detail Level** (`notifications.detail_level`: Full Details, the default, or Minimal Details; each person may choose their own), **Push notifications (PWA)** (`notifications.push_enabled`, default on), **Repeat cooldown for recurring conditions** (`notifications.repeat_cooldown_hours`, default 24), delivery problems, **Templates** (wording, branding name, footer / help text, icon, severity shown and action labels per event and channel, with previews and TEST sends; the mandatory text of security events is locked; main administrator), **Delivery history**; SMTP and Telegram setup with tests; WhatsApp status (planned). Each person chooses optional notifications per event and channel (in-app, email, Telegram, push) under My account → Notifications, turns on push per device and sets the **Push notification detail** (`me.push_preview`: Minimal, Standard, Detailed). See [notifications](notifications.md) and [critical and optional notifications](expiry-rules.md#critical).

## Authentication {#authentication}

Session length, reset-link lifetime (`auth.reset_token_minutes`, default 30, 5–1440), sign-in rate limit, authenticator apps, passkeys, **Passkey sign-in mode**, required two-step verification, the re-confirmation window, Google sign-in with diagnostics, and **External identity providers**.

**Passkey sign-in mode** (`auth.passkey_mode`, Change Set P) replaces the earlier *Allow passwordless passkey sign-in* (`auth.allow_passwordless`):

| Value | Effect |
|---|---|
| **Passwordless** (default) | The sign-in page offers **Sign in with Passkey** before the password; a passkey verified with fingerprint, face or PIN signs the person in on its own |
| **Password + Passkey** (`mfa`) | Passkeys are only used as the second step after the password; switching to it stops passwordless sign-in at once |

The main administrator's password and recovery codes keep working in both modes. On upgrade an explicit earlier choice is kept. See [passkeys](passkeys.md#policy).

Password resets for members are not a setting: use **Reset password…** in Family & access or Users. See [password reset](password-reset.md).

### External identity providers {#external-idp}

authentik over OpenID Connect: enable switch, issuer, client ID and secret (encrypted), scopes, button label and logo, account provisioning (default *Existing Personal DM accounts only*), claim names, optional group-to-role mapping (Member or Administrator), **Test connection** and the list of linked accounts with **Revoke**. See [authentik](authentik.md).

## Storage & backup {#storage}

Backup destination, schedule (daily, weekly or monthly; see [schedule](backup-restore.md#schedule)), retention, keys, *Back up now*, next run and last result, integrity check.

## Activity & health {#activity}

Service and tool health, disk space, failed jobs, the audit log with filters, and audit retention (default 730 days; 0 keeps forever). The audit log is not tamper-proof against someone with root access to the server.

## Performance {#performance}

**Admin Settings → Activity & Health → Performance** (administrators) shows response times, background jobs, server load, cache use and
recent performance events; the main administrator can download the **Performance Diagnostic Report** and set the
adaptive throttling thresholds (CPU, available memory, swap, disk pressure, longest postponement), the slow-request
warning and how long measurements are kept. See [Performance](performance.md#dashboard).

Settings itself loads one section at a time: only the section you open is fetched, and a section you opened before
appears at once while it refreshes. Saved changes apply from the next request.

## Secrets {#secrets}

Passwords and tokens are stored encrypted and never displayed again. Leave a secret field empty to keep the stored value; use *Clear stored value* to remove it.

## Future features {#future}

Nothing is listed here at the moment. Features that used to be listed are now available: **WhatsApp Personal**
(experimental, see [WhatsApp Personal](whatsapp-personal.md)), **Discord** (see [Discord](discord.md)) and
**Local AI** (see [Local AI](local-ai.md)).

## Security center {#security}

**Admin Settings → Security & Access → Security**, for the main administrator and Administrators: Overview with Security Health, Internet Ready and **Deployment exposure** (`security.deployment`, default LAN only), Security test, OS updates and reboot, Firewall (monitoring only), Security records (`security.log_retention_days`, default 365, minimum 365; cleanup analysis and purge), Storage (`storage.warn_percent` 80, `storage.critical_percent` 90; safe cleanup). See [Security center](security-center.md).

### Antivirus {#antivirus}

**Admin Settings → Security & Access → Security → Antivirus**: the status (Healthy, Degraded, Unavailable, Error, Turned off), **Run self-test** and **Diagnose / Repair**, scanning on/off (`antivirus.enabled`), the clamd socket (`antivirus.socket`, `/run/clamav/clamd.ctl`; `personaldocs antivirus repair` sets it to the socket clamd really serves), maximum scan size (`antivirus.max_scan_mb`, default 50 MB), library re-scan schedule (Disabled, Daily, Weekly, Monthly; default Disabled), *Definitions out of date after* (2 days) and *critically stale* (7 days), the quarantine and **Update now**. See [Antivirus](antivirus.md).

### Access policy {#access-policy}

**Admin Settings → Security & Access → Security → Access policy** (main administrator; formerly *Security & access*): login audit retention, failed-sign-in protection, GeoIP (MaxMind) credentials, traffic analytics and security alerts, plus the
country/IP access policy. See [Security & access](security-access.md).

## Local AI {#local-ai}

AI server profiles and feature switches (OCR assist, smart organisation, semantic search, document assistant). See [Local AI](local-ai.md).
