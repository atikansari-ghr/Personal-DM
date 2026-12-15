#!/usr/bin/env bash
# Browser end-to-end flow, accessibility audit and desktop/tablet/mobile parity checks against a throwaway instance.
# Needs an EMPTY database configured through PD_DB_* (it runs the first-run setup), Chromium for Playwright,
# and `npm ci` in tests/e2e. Usage: scripts/e2e.sh
set -euo pipefail
cd "$(dirname "$0")/.."
PY=${PY:-.venv/bin/python}
# Production settings (debug off, own secret key, the services' UMask), so the security pages and the guide
# screenshots show what a real installation shows rather than findings about a debug test server.
umask 027
export PD_DEBUG=0 PD_PUBLIC_ORIGIN=http://localhost:8000
export PD_SECRET_KEY; PD_SECRET_KEY=$(head -c 48 /dev/urandom | od -An -tx1 | tr -d ' \n')
export PD_DATA_DIR=${PD_DATA_DIR:-$(mktemp -d)/data} PD_CONFIG_DIR=${PD_CONFIG_DIR:-$(mktemp -d)/config}
LOGDIR=$(mktemp -d)
# light-ocr, the primary OCR engine of a real installation (pinned npm package, CPU only), unless one is provided
if [ -z "${PD_LIGHT_OCR_HOME:-}" ] && command -v npm >/dev/null; then
  mkdir -p "$LOGDIR/light-ocr" && cp backend/light-ocr/package.json backend/light-ocr/package-lock.json "$LOGDIR/light-ocr/"
  (cd "$LOGDIR/light-ocr" && npm ci --omit=dev --no-audit --no-fund >/dev/null) && export PD_LIGHT_OCR_HOME="$LOGDIR/light-ocr"
fi
(cd backend && ../$PY manage.py migrate --noinput >/dev/null)
# Antivirus: use a local clamd when one runs, otherwise the fake clamd from the tests (EICAR test string only).
CLAMD_SOCK=/run/clamav/clamd.ctl
FAKE_CLAMD=""
if [ ! -S "$CLAMD_SOCK" ]; then
  CLAMD_SOCK="$LOGDIR/clamd.sock"
  $PY tests/fake_clamd.py "$CLAMD_SOCK" >"$LOGDIR/clamd.log" 2>&1 &
  FAKE_CLAMD=$!
  for _ in $(seq 1 20); do [ -S "$CLAMD_SOCK" ] && break; sleep 0.5; done
fi
(cd backend && ../$PY manage.py shell -c "from apps.core import config; config.set_value('antivirus.socket', '$CLAMD_SOCK')" >/dev/null)
TOKEN=$(cd backend && ../$PY manage.py setup_token | sed -n 2p | tr -d ' ')
FIXTURE="$LOGDIR/scan.pdf"
$PY -c "import sys; sys.path.insert(0, 'tests'); from fixtures import make_image_pdf; open('$FIXTURE', 'wb').write(make_image_pdf('SAMPLE DOCUMENT - NOT A REAL PASSPORT\nSurname ANSARI  Given names AB\nDate of issue 19 Oct 2016\nDate of expiry 18 Oct 2026'))"
(cd backend && exec ../.venv/bin/gunicorn personaldocs.wsgi --config ../deployment/gunicorn.conf.py -b 127.0.0.1:8000 --timeout 300 >"$LOGDIR/web.log" 2>&1) &
WEB=$!
(cd backend && exec ../$PY manage.py worker >"$LOGDIR/worker.log" 2>&1) &
WORKER=$!
# WhatsApp Personal: the fake bridge from the tests (same HTTP API, no WhatsApp traffic, obviously fake QR)
WA_TOKEN=$(head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n')
( umask 077; mkdir -p "$PD_CONFIG_DIR"; printf '%s' "$WA_TOKEN" >"$PD_CONFIG_DIR/whatsapp-bridge.token" )
$PY tests/fake_whatsapp_bridge.py "$WA_TOKEN" "$LOGDIR/wa.port" 8095 >"$LOGDIR/wa.log" 2>&1 &
FAKE_WA=$!
for _ in $(seq 1 20); do [ -s "$LOGDIR/wa.port" ] && break; sleep 0.5; done
WA_BRIDGE="http://127.0.0.1:$(cat "$LOGDIR/wa.port")"
(cd backend && ../$PY manage.py shell -c "from apps.core import config; config.set_value('whatsapp.bridge_url', '$WA_BRIDGE')" >/dev/null)
# Demo instance with its connections set up, so the guide screenshots show a configured system rather than
# "not configured" warnings: a local SMTP sink (nothing leaves the machine) and a local authentik stand-in.
$PY tests/fake_smtp.py "$LOGDIR/smtp.port" >"$LOGDIR/smtp.log" 2>&1 &
FAKE_SMTP=$!
$PY tests/fake_oidc.py "$LOGDIR/oidc.issuer" >"$LOGDIR/oidc.log" 2>&1 &
FAKE_OIDC=$!
for _ in $(seq 1 20); do [ -s "$LOGDIR/smtp.port" ] && [ -s "$LOGDIR/oidc.issuer" ] && break; sleep 0.5; done
export AUTHENTIK_ISSUER; AUTHENTIK_ISSUER=$(cat "$LOGDIR/oidc.issuer")
(cd backend && ../$PY manage.py shell -c "
from apps.core import config
config.set_value('smtp.host', '127.0.0.1'); config.set_value('smtp.port', $(cat "$LOGDIR/smtp.port"))
config.set_value('smtp.security', 'none'); config.set_value('smtp.from_address', 'personal-dm@family.example')
config.set_value('smtp.enabled', True)
# the demo family does not use Telegram, so critical notifications go in-app and by email
config.set_value('notifications.critical_channels', ['in_app', 'email'])" >/dev/null)
MAINT=""
trap 'kill $WEB $WORKER $FAKE_CLAMD $FAKE_WA $FAKE_SMTP $FAKE_OIDC $MAINT 2>/dev/null || true; rm -rf "$LOGDIR/backup-destination"' EXIT
for _ in $(seq 1 30); do curl -fsS http://127.0.0.1:8000/api/health >/dev/null 2>&1 && break; sleep 1; done
BASE=http://localhost:8000 SETUP_TOKEN="$TOKEN" FIXTURE="$FIXTURE" node tests/e2e/flow.mjs
# the demo family's (example-domain) email addresses, so email notifications are deliverable to the local SMTP sink
(cd backend && ../$PY manage.py shell -c "
from django.contrib.auth import get_user_model
for u in get_user_model().objects.filter(email=''): u.email = f'{u.username}@family.example'; u.save(update_fields=['email'])" >/dev/null)
BASE=http://localhost:8000 node tests/e2e/a11y.mjs
$PY tests/e2e/make_parity_fixtures.py "$LOGDIR/parity" >/dev/null
BASE=http://localhost:8000 PARITY="$LOGDIR/parity" node tests/e2e/parity.mjs
# application-wide layout audit at seven viewport classes + document-header geometry regression (Change Set R)
BASE=http://localhost:8000 node tests/e2e/layout.mjs
# offline access per account + device, installed-app identity, premium themes (Change Set S)
BASE=http://localhost:8000 node tests/e2e/offline.mjs
BASE=http://localhost:8000 node tests/e2e/pwa.mjs
BASE=http://localhost:8000 node tests/e2e/themes.mjs
# Backup & Recovery, Recovery Explorer, notification routing, sign-in security, rich Help (Change Set T)
export PD_E2E_BACKUP_DIR="$LOGDIR/backup-destination"   # shared by recovery.mjs and screenshots.mjs
BASE=http://localhost:8000 node tests/e2e/recovery.mjs
# Change Set AB: a stand-in for personaldocs-host.service (real host helper, scripted personaldocs command)
export MAINT_SCENARIO="$LOGDIR/maint-scenario"
echo ok >"$MAINT_SCENARIO"
$PY tests/e2e/maint_helper.py "$PD_DATA_DIR" "$MAINT_SCENARIO" >"$LOGDIR/maint.log" 2>&1 &
MAINT=$!
# folder tree geometry, sign-in designs, map provider states, WhatsApp/Discord connections (Change Set U)
BASE=http://localhost:8000 WA_BRIDGE="$WA_BRIDGE" WA_TOKEN="$WA_TOKEN" node tests/e2e/corrective.mjs
# repeatable public screenshots with quality and privacy gates; smaller files when pngquant is installed
BASE=http://localhost:8000 WA_BRIDGE="$WA_BRIDGE" WA_TOKEN="$WA_TOKEN" node tests/e2e/screenshots.mjs
# menu redesign: Personal | Admin Settings switch, grouped Admin Settings with sub-tabs, per-role menus
BASE=http://localhost:8000 node tests/e2e/menu.mjs
# Calendar page, coloured calendars, birthdays and reminders, and the context-aware settings search.
BASE=http://localhost:8000 node tests/e2e/calendar.mjs
# Face ID / fingerprint passkeys, protected folders, app lock, sealed offline copies (Change Set AC). Last: it registers
# (and removes again) a passkey on the administrator, which would change the sign-in of the suites above.
BASE=http://localhost:8000 node tests/e2e/protected.mjs
if command -v pngquant >/dev/null 2>&1; then
  pngquant --force --skip-if-larger --quality 85-98 --ext .png docs/images/screenshots/*.png || true
fi
