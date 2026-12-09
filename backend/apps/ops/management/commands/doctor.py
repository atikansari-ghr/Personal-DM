"""Diagnostics with redacted output: `personaldocs doctor`."""
import shutil
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand
from django.db import connection
from django.db.migrations.executor import MigrationExecutor


class CliSink:
    """Prints one line per check, as `personaldocs doctor` always did: [OK] / [FAIL] / [WARN] / [INFO], plus the
    explicit statuses NOT CONFIGURED, NOT APPLICABLE and NOT TESTED (Change Set AB)."""

    def __init__(self, out):
        self.out, self.ok = out, True

    def section(self, name):
        pass

    def report(self, name, good, detail=""):
        self.ok = self.ok and good
        self.out.write(f"[{'OK' if good else 'FAIL'}] {name}{(' - ' + detail) if detail else ''}")

    def warn(self, name, detail=""):
        self.out.write(f"[WARN] {name}{(' - ' + detail) if detail else ''}")

    def info(self, name, detail=""):
        self.out.write(f"[INFO] {name}{(' - ' + detail) if detail else ''}")

    def status(self, name, state, detail=""):
        self.out.write(f"[{state}] {name}{(' - ' + detail) if detail else ''}")


class Command(BaseCommand):
    help = "Diagnose configuration, services, tools, storage and database state (read-only)."

    def handle(self, *args, **opts):
        sink = CliSink(self.stdout)
        self.run_checks(sink)
        raise SystemExit(0 if sink.ok else 1)

    def _section(self, name):
        sink = getattr(self, "_sink", None)
        if sink is not None:
            sink.section(name)

    def _status(self, name, state, detail=""):
        sink = getattr(self, "_sink", None)
        if sink is not None:
            sink.status(name, state, detail)

    def run_checks(self, sink):
        """Every diagnostic, written to ``sink``. Shared by the CLI and Admin Settings → System → Maintenance & Operations →
        Doctor (apps/ops/diagnostics.py), so both always run the same checks. Read-only: only the ClamAV self-test
        writes temporary files, and removes them."""
        self._sink = sink
        report, warn, info = sink.report, sink.warn, sink.info
        sink.section("Database")
        try:
            with connection.cursor() as cur:
                cur.execute("SELECT version()")
                report("database reachable", True, cur.fetchone()[0].split(",")[0])
            pending = MigrationExecutor(connection).migration_plan(MigrationExecutor(connection).loader.graph.leaf_nodes())
            report("migrations applied", not pending, f"{len(pending)} pending" if pending else "")
        except Exception as exc:  # noqa: BLE001
            report("database reachable", False, exc.__class__.__name__)
        sink.section("Filesystem")
        for d in (settings.DATA_DIR, settings.ORIGINALS_DIR, settings.DERIVATIVES_DIR, settings.STAGING_DIR, settings.TMP_DIR):
            p = Path(d)
            report(f"directory {p}", p.is_dir() and shutil.os.access(p, shutil.os.W_OK))
        from apps.core import crypto

        report("encryption key present", crypto.key_path().exists(), str(crypto.key_path()))
        sink.section("Required packages")
        for name, cmd in (("ocrmypdf", settings.OCRMYPDF_CMD[0]), ("tesseract", settings.TESSERACT_CMD), ("libreoffice", settings.SOFFICE_CMD),
                          ("pdftoppm", settings.PDFTOPPM_CMD), ("pg_dump", settings.PG_DUMP_CMD)):
            report(f"tool {name}", shutil.which(cmd) is not None)
        from apps.library import ocr_policy

        missing = ocr_policy.missing_languages()
        report("OCR language packs installed", not missing,
               f"missing: {', '.join(missing)} (run `sudo personaldocs repair`)" if missing else ", ".join(ocr_policy.installed_languages()))
        sink.section("Storage")
        du = shutil.disk_usage(settings.DATA_DIR if Path(settings.DATA_DIR).exists() else "/")
        report("free disk > 2 GB", du.free > 2 * 1024 ** 3, f"{du.free // 1024 ** 2} MB free")
        sink.section("HTTPS & security")
        report("public origin uses HTTPS", settings.PUBLIC_ORIGIN.startswith("https://"), settings.PUBLIC_ORIGIN)
        sink.section("Application")
        report("frontend built", (settings.FRONTEND_DIST / "index.html").exists())
        icons = ["manifest.webmanifest", "apple-touch-icon.png", "icon-192.png", "icon-512.png", "icon-maskable-512.png",
                 "favicon.ico", "favicon-32.png"]
        missing = [f for f in icons if not (settings.FRONTEND_DIST / f).exists()]
        report("app icons and manifest (PWA identity)", not missing,
               ("missing: " + ", ".join(missing)) if missing else "served without sign-in; check the proxy with: sudo personaldocs check-access")
        sink.section("Services & workers")
        try:
            self._service_checks(report, warn, info)
        except Exception as exc:  # noqa: BLE001
            sink.status("service checks", "NOT TESTED", f"could not run ({exc.__class__.__name__})")
        sink.section("Backup & recovery")
        try:
            self._recovery_checks(report, warn, info)
        except Exception as exc:  # noqa: BLE001 - diagnostics must not crash
            sink.status("backup & recovery checks", "NOT TESTED", f"could not run ({exc.__class__.__name__})")
        sink.section("Services & workers")
        from apps.core.models import Job

        failed = Job.objects.filter(status="failed").count()
        report("no failed jobs", failed == 0, f"{failed} failed" if failed else "")
        sink.section("Security & authentication")
        try:
            self._security_checks(report, warn, info)
        except Exception as exc:  # noqa: BLE001 - diagnostics must not crash
            sink.status("security checks", "NOT TESTED", f"could not run ({exc.__class__.__name__})")
        sink.section("Antivirus & host")
        try:
            self._operations_checks(report, warn, info)
        except Exception as exc:  # noqa: BLE001
            sink.status("antivirus/host checks", "NOT TESTED", f"could not run ({exc.__class__.__name__})")
        sink.section("OCR engines")
        try:
            self._ocr_checks(report, warn, info)
        except Exception as exc:  # noqa: BLE001
            sink.status("OCR engine checks", "NOT TESTED", f"could not run ({exc.__class__.__name__})")

    def _service_checks(self, report, warn, info):
        """Change Set AB: the Personal DM services under systemd (read only) and the worker/scheduler heartbeats."""
        import subprocess
        from datetime import timedelta

        from django.utils import timezone

        from apps.notify.models import SchedulerRun

        if shutil.which("systemctl") and Path("/run/systemd/system").is_dir():
            for unit in ("personaldocs-web", "personaldocs-worker", "personaldocs-scheduler"):
                try:
                    state = subprocess.run(["systemctl", "is-active", unit], capture_output=True, text=True, timeout=10).stdout.strip()
                except (OSError, subprocess.SubprocessError):
                    state = "unknown"
                report(f"service {unit}", state == "active", state or "unknown")
        else:
            self._status("Personal DM services (systemd)", "NOT APPLICABLE", "not running under systemd here")
        hb = SchedulerRun.objects.filter(name="worker_heartbeat").first()
        alive = bool(hb and hb.last_run_at and timezone.now() - hb.last_run_at < timedelta(minutes=5))
        report("worker running (processes background jobs)", alive,
               f"last heartbeat {hb.last_run_at:%Y-%m-%d %H:%M} UTC" if hb and hb.last_run_at else "no heartbeat (systemctl status personaldocs-worker)")

    def _security_checks(self, report, warn, info):
        import os
        from datetime import date, timedelta

        from django.utils import timezone

        from apps.core import config
        from apps.security import geoip, netutil, traffic
        from apps.security.models import GeoPolicy, LoginEvent

        self._section("Security & authentication")
        # Real client IP behind NPM / Pangolin
        info("trusted proxies", ", ".join(str(n) for n in netutil.trusted_networks()) or "none")
        recent = list(LoginEvent.objects.filter(at__gte=timezone.now() - timedelta(days=14)).values_list("ip", flat=True)[:30])
        hints = netutil.proxy_diagnostics([str(i) for i in recent if i])
        for h in hints:
            warn("real client IP", h)
        if recent and not hints:
            report("real client IPs recorded", True, f"{len(set(recent))} distinct addresses in recent sign-ins")
        # Access policy and GeoIP
        pol = GeoPolicy.get()
        gst = geoip.status()
        if os.environ.get("PD_ACCESS_POLICY_DISABLED") == "1":
            warn("access policy", "emergency switch PD_ACCESS_POLICY_DISABLED=1 is set: country/IP rules are NOT enforced")
        if pol.enabled and pol.mode != "off":
            report("access policy GeoIP database", gst["installed"] and not (gst["last_error"] and not gst["build_date"]),
                   f"mode={pol.mode}; without it every public address counts as 'unknown' ({pol.unknown_action})")
        else:
            info("access policy", "geographic filtering off")
        if gst["installed"]:
            age = (date.today() - date.fromisoformat(gst["build_date"])).days if gst["build_date"] else None
            if age is not None and age > 45:
                warn("GeoIP database age", f"{age} days old; update it (Admin Settings → Security & Access → Security → Access policy)")
            else:
                report("GeoIP database", True, f"{gst['database_type']} from {gst['build_date']}")
        if gst["last_error"]:
            warn("GeoIP last update", gst["last_error"])
        # GoAccess
        if config.get("goaccess.enabled"):
            st = traffic.status()
            report("access log configured", bool(st["access_log"]), st["access_log"] or "set PD_ACCESS_LOG (personaldocs repair does this)")
            if not st["goaccess_installed"]:
                warn("GoAccess", "not installed; the built-in summary is used (apt-get install goaccess)")
            last = st["last_report"]
            if not last or last < (timezone.now() - timedelta(hours=3)).isoformat():
                warn("traffic report", "older than 3 hours or missing; is personaldocs-scheduler running?")
            if st["error"]:
                warn("GoAccess report", st["error"])
        # Passkeys / WebAuthn
        if config.get("auth.allow_passkeys"):
            from apps.accounts.passkeys import diagnostics

            for name, good, detail in diagnostics():
                (report if good else lambda n, g, d: warn(n, d + " (passkeys will not work)"))(f"passkeys: {name}", good, detail)
        # AI Document Intelligence (Change Set Z): mode, default profile, provider/model/capabilities/authentication.
        # Never prints API keys or tokens: only whether one is stored.
        from apps.ai import service as ai_service

        self._section("AI providers")
        info("AI mode", ai_service.MODE_LABELS[ai_service.mode()] + ("" if config.get("ai.enabled") else " (AI features switched off)"))
        if not config.get("ai.enabled") or ai_service.mode() == "ocr_only":
            self._status("AI providers", "NOT CONFIGURED", "AI is switched off (Admin Settings → Documents & OCR → AI); nothing to check")
        if config.get("ai.enabled") and ai_service.mode() != "ocr_only":
            from apps.ai.models import AIJob, AIProfile
            from apps.ai.providers import AIError, provider_for

            p = ai_service.default_profile()
            report("AI default profile", p is not None, p.name if p else "Admin Settings → Documents & OCR → AI → Add AI profile")
            if p is not None:
                caps = ai_service.profile_capabilities(p)
                info("AI default profile details",
                     f"{dict(AIProfile.PROVIDERS).get(p.provider, p.provider)}, {'Cloud' if p.is_cloud else 'Local'}, "
                     f"text model {p.text_model or '—'}, vision model {p.vision_model or '—'}, "
                     f"capabilities: {', '.join(k for k, v in caps.items() if v) or 'none'}, "
                     f"API key {'stored (encrypted)' if p.api_key_enc else 'not set'}")
                if p.is_cloud:
                    info("AI Cloud data policy", "sends: " + (", ".join(sorted(ai_service.allowed_categories(p))) or "nothing")
                         + ("; automatic AI may use it" if config.get("ai.cloud_automatic") else "; automatic AI never uses it"))
                try:
                    models = provider_for(p).list_models()
                    ok = not p.text_model or not models or p.text_model in models
                    (info if ok else warn)("AI provider reachable and authenticated",
                                           f"{len(models)} models listed" + ("" if ok else f"; text model “{p.text_model}” not offered"))
                except AIError as exc:
                    warn("AI provider reachable and authenticated", f"{exc.category}: {str(exc)[:160]}")
                if p.last_test:
                    info("AI profile last test", f"{p.last_test.get('kind')} {'passed' if p.last_test.get('ok') else 'failed'} at {p.last_test.get('at')}")
            # Change Set AA: processing source, the Local profile that can read originals, and the OCR fallback chain
            from apps.ai import direct
            from apps.library import ocr_engines

            src = direct.default_source()
            info("AI default processing source", direct.LABELS[src])
            eligible = [x for x in AIProfile.objects.filter(enabled=True) if direct.capabilities(x)["direct"]]
            if src != "ocr_text":
                (info if eligible else warn)(
                    "AI Local profile for original documents",
                    ", ".join(f"{x.name} (vision {direct.capabilities(x)['vision_tested']}, pages per request "
                              f"{ {'supported': 'several', 'unsupported': 'one'}.get(direct.capabilities(x)['multipage_tested'], 'not tested')})"
                              for x in eligible)
                    or "none — original documents fall back to OCR text (add a vision model to a Local profile and run Test Profile)")
            if p is not None:
                dc = direct.capabilities(p)
                info("AI default profile document capabilities",
                     f"image {'yes' if dc['vision'] else 'no'}, PDF {'yes (pages rendered locally)' if dc['pdf'] else 'no'}, "
                     f"TIFF {'yes (converted locally)' if dc['tiff'] else 'no'}, structured output {dc['structured_output']}, "
                     f"up to {dc['max_pages']} page(s) and {dc['max_mb']} MB")
            info("AI OCR fallback chain", " → ".join(ocr_engines.engine_order()) + f" ({config.get('processing.ocr_mode')})")
            for x in AIProfile.objects.filter(enabled=True, location="cloud"):
                warn("AI Cloud profile", f"profile '{x.name}' sends permitted document content to a cloud service")
            failed = AIJob.objects.filter(status="failed", created_at__gte=timezone.now() - timedelta(days=1)).count()
            if failed:
                warn("AI jobs", f"{failed} failed in the last 24 hours (Admin Settings → Documents & OCR → AI → AI jobs)")

    def _ocr_checks(self, report, warn, info):
        """Change Set Q: PaddleOCR / PP-OCRv5 — versions, models, a real inference self-test, queue and storage."""
        from apps.core import config
        from apps.core.models import Job
        from apps.library import ocr_admin, ocr_engines

        if not config.get("processing.ocr_enabled"):
            info("OCR", "turned off in Admin Settings → Documents & OCR → OCR & processing")
            self._status("OCR engines", "NOT CONFIGURED", "OCR is switched off")
            return
        order = ocr_engines.engine_order()
        engine = order[0]
        info("OCR engine order", " → ".join(ocr_engines.ENGINE_LABELS.get(e, e) for e in order)
             + f" (mode: {'Auto' if config.get('processing.ocr_mode') != 'primary_only' else 'Primary only'})")
        soft = lambda n, ok, d: (info if ok else warn)(n, d)  # noqa: E731 - an engine that is only a fallback
        lo = ocr_engines.light_ocr_status(refresh=True)
        if "light-ocr" in order or lo.get("installed"):
            (report if engine == "light-ocr" else soft)(
                "light-ocr installed", bool(lo.get("installed") and not lo.get("error")),
                (f"{lo.get('version') or 'light-ocr'} ({lo.get('home')})" if lo.get("installed") else f"{lo.get('home')} missing")
                + (f" — {lo.get('error')}" if lo.get("error") else "") + ("" if lo.get("installed") else " → sudo personaldocs repair"))
            if lo.get("installed") and not lo.get("error"):
                res = ocr_engines.light_ocr_selftest()
                (report if engine == "light-ocr" else soft)(
                    "light-ocr recognition self-test", bool(res.get("healthy")),
                    f"read “{res.get('text', '')}” in {res.get('wall_seconds', '?')} s" if res.get("ok") else str(res.get("message")))
        st = ocr_engines.paddle_status(refresh=True)
        (report if engine == "paddleocr" else soft)(
            "PaddleOCR installed", bool(st.get("installed") and not st.get("error")),
            (f"PaddleOCR {st.get('paddleocr')}, PaddlePaddle {st.get('paddle')} ({st.get('python')})" if st.get("installed")
             else f"{st.get('python')} missing") + (f" — {st.get('error')}" if st.get("error") else "")
            + ("" if st.get("installed") else " → sudo personaldocs repair"))
        if st.get("installed") and st.get("cpu_avx") is False:
            report("CPU supports AVX (needed by PaddlePaddle)", False, "set the container CPU type to host / x86-64-v2-AES or newer")
        if st.get("installed"):
            report("PP-OCRv5 models for the offered language profiles", not st.get("missing_models"),
                   "all present" if not st.get("missing_models") else "missing: " + ", ".join(st["missing_models"])
                   + " → sudo personaldocs ocr install-models")
            res = ocr_engines.paddle_selftest()
            report("PaddleOCR inference self-test (import alone is not enough)", bool(res.get("healthy")),
                   f"read “{res.get('text', '')}” in {res.get('seconds', '?')} s" if res.get("ok") else str(res.get("message")))
        tess = ocr_engines.tesseract_version()
        info("Tesseract (Legacy / fallback)", tess)
        info("OCR language profiles offered", ", ".join(ocr_engines.offered_profiles()))
        info("OCR queue", f"{Job.objects.filter(kind='ocr_run', status=Job.QUEUED).count()} queued, "
                          f"{Job.objects.filter(kind='ocr_run', status=Job.RUNNING).count()} running, "
                          f"{config.get('processing.heavy_concurrency')} at a time, PaddleOCR limit {config.get('processing.paddle_memory_mb')} MB")
        tmp = Path(settings.TMP_DIR)
        if tmp.exists():
            mode = tmp.stat().st_mode & 0o777
            (info if not mode & 0o007 else warn)("OCR temporary directory", f"{tmp} (mode {oct(mode)})" +
                                               ("" if not mode & 0o007 else " — readable by other users; chmod 750"))
        usage = ocr_admin.storage_usage()
        orphans = ocr_admin.orphan_analysis(summary=True)
        info("OCR data stored", f"{usage['total'] // 1024} KB (text, blocks, searchable copies, AI chunks)")
        if orphans["count"]:
            warn("Orphaned OCR data", f"{orphans['count']} item(s), {orphans['bytes'] // 1024} KB — Admin Settings → Documents & OCR → OCR & processing → "
                                      "Existing OCR Data → Analyze / Clean")

    def _recovery_checks(self, report, warn, info):
        """Change Set T: backup & recovery, notification channels, GeoIP and map - never prints a secret."""
        from datetime import timedelta

        from django.utils import timezone

        from apps.core import config
        from apps.notify.models import OutboxMessage, SchedulerRun
        from apps.ops import bk_engine, bk_keys
        from apps.ops.bk_destinations import DestError, provider
        from apps.ops.models import BackupDestination, RecoveryCopy, RecoveryPoint

        hb = SchedulerRun.objects.filter(name="scheduler_heartbeat").first()
        report("scheduler running", bool(hb and hb.last_run_at and timezone.now() - hb.last_run_at < timedelta(minutes=5)),
               f"last tick {hb.last_run_at:%Y-%m-%d %H:%M} UTC" if hb and hb.last_run_at else "no heartbeat (systemctl status personaldocs-scheduler)")
        h = bk_engine.health()
        lv = h.get("latest_verified")
        report("backup & recovery health (from verified recovery points)", h["state"] != "critical",
               f"{h['label']}" + (f"; newest verified {lv['kind']} {lv['created_at'][:16]}" if lv else "; no verified recovery point"))
        for w in h["warnings"]:
            warn("backup", w)
        broken = [p for p in RecoveryPoint.objects.filter(deleted_at__isnull=True, kind="incremental")[:200]
                  if any(x.deleted_at or x.status == "failed" for x in p.chain()[:-1])]
        report("full/incremental chains intact", not broken, f"{len(broken)} incremental point(s) with a missing base" if broken else "")
        for d in BackupDestination.objects.filter(enabled=True):
            try:
                r = provider(d).test()
                report(f"backup destination “{d.name}” ({d.kind})", True, (f"{r['free'] // 1024 ** 3} GB free" if r.get("free") else "reachable"))
            except DestError as exc:
                report(f"backup destination “{d.name}” ({d.kind})", False, f"{exc.code}: {exc}")
        report("Recovery Readiness (Emergency Recovery Package)", h["readiness"]["state"] in ("ready", "no_key"), h["readiness"]["label"])
        info("recovery validation", h["validation"]["label"])
        pending = RecoveryCopy.objects.filter(state__in=["retry_pending", "unavailable"]).count()
        if pending:
            warn("backup copies waiting for a retry", str(pending))
        if bk_keys.active() is None:
            info("Backup Recovery Key", "created with the first encrypted backup")
        if bk_engine.legacy_backups():
            info("legacy folder backups (format 1)", f"{len(bk_engine.legacy_backups())} kept; restorable with personaldocs restore")
        self._section("Notifications")
        from apps.notify import whatsapp

        svc = whatsapp.service_status()
        if config.get("whatsapp.enabled") or svc.get("reachable"):
            st = whatsapp.bridge_status() if config.get("whatsapp.enabled") else svc
            hint = " - update with: sudo personaldocs whatsapp-bridge update" if svc.get("update_available") else ""
            report("WhatsApp Personal bridge (experimental)", st.get("state") in ("healthy", "ready_disabled") and not svc.get("update_available"),
                   f"{st.get('label')} {svc.get('version', '')} (tested: {svc.get('pinned')}){hint}")
        else:
            info("WhatsApp Personal bridge", "disabled (optional)")
        from apps.notify.models import DiscordWebhook

        info("Discord", f"{'on' if config.get('discord.enabled') else 'off'}; {DiscordWebhook.objects.count()} webhook(s) configured")
        stuck = OutboxMessage.objects.filter(status="pending", created_at__lt=timezone.now() - timedelta(hours=6)).exclude(hold="quiet_hours").count()
        report("notification queue moving", stuck == 0, f"{stuck} message(s) waiting more than 6 hours" if stuck else "")
        self._section("Security & authentication")
        from apps.security import geoip

        report("GeoIP database available", geoip.db_path().exists(), str(geoip.db_path()) if geoip.db_path().exists() else
               "not installed; locations show as approximate country only when available (Admin Settings → Security & Access → Security → Access)")
        from apps.core.registry import BY_KEY

        if "security.map_provider" in BY_KEY:
            from apps.security import mapprov

            r, h = mapprov.resolved(), mapprov.health()
            url = r["url"]
            ok_map = not config.get("security.map_enabled") or (url.startswith("https://") and all(x in url for x in ("{z}", "{x}", "{y}")))
            where = url.split("/{")[0].split("?")[0] if url else ("map off" if not config.get("security.map_enabled") else "no tile address or key")
            report("login map provider", ok_map, f"{mapprov.PRESETS[r['provider']]['label']}: {where}")
            if config.get("security.map_enabled") and h.get("state") == "failed":
                warn("login map last test failed", h.get("detail", ""))

    def _operations_checks(self, report, warn, info):
        """Change Set M: antivirus, signatures, host helper, exposure, storage thresholds, pending reboot."""
        from apps.core import config
        from apps.ops import host
        from apps.security import antivirus

        if config.get("antivirus.enabled"):
            h = antivirus.health(refresh=True)
            info("ClamAV socket used by the app", str(h.get("socket")))
            report("ClamAV scanner operational (reachable and scans)", h.get("state") in ("healthy", "degraded"),
                   f"{h.get('state_label')}: " + (h.get("error") or h.get("engine") or "")
                   + ("" if h.get("state") in ("healthy", "degraded") else " → sudo personaldocs antivirus repair"))
            if h.get("state") in ("healthy", "degraded"):
                st = antivirus.self_test()
                report("ClamAV self-test (clean file + EICAR, temporary files removed)", st["ok"], st["detail"])
            if h.get("signatures_date"):
                detail = f"version {h.get('signatures')}, {h.get('signature_age_days')} days old"
                if h.get("critically_stale"):
                    report("ClamAV signatures up to date", False, detail + " (check clamav-freshclam)")
                elif h.get("stale"):
                    warn("ClamAV signatures", detail)
                else:
                    info("ClamAV signatures", detail)
            from apps.library.models import DocumentVersion

            stuck = DocumentVersion.objects.filter(av_status="pending").count()
            if stuck:
                info("files waiting for an antivirus scan", str(stuck))
        else:
            warn("antivirus scanning", "turned off in Admin Settings → Security & Access → Security → Antivirus")
            self._status("ClamAV scanner", "NOT CONFIGURED", "antivirus scanning is off")
        self._section("Antivirus & host")
        if host.installed():
            info("host helper", "installed (Admin Settings → Security & Access → Security can check updates, firewall and reboot)")
        else:
            warn("host helper", "not installed; run `sudo personaldocs repair`")
        if config.get("security.deployment") == "internet" and not settings.PUBLIC_ORIGIN.startswith("https://"):
            report("Internet-facing deployment uses HTTPS", False, "set PD_PUBLIC_ORIGIN to the https:// address")
        warn_pct, crit_pct = int(config.get("storage.warn_percent")), int(config.get("storage.critical_percent"))
        import shutil as _sh

        du = _sh.disk_usage(settings.DATA_DIR if Path(settings.DATA_DIR).exists() else "/")
        pct = du.used / du.total * 100 if du.total else 0
        if pct >= crit_pct:
            report("storage below the critical threshold", False, f"{pct:.0f}% used (critical at {crit_pct}%)")
        elif pct >= warn_pct:
            warn("storage", f"{pct:.0f}% used (warning at {warn_pct}%)")
        from apps.library import doctypes

        r = doctypes.report()
        info("document types", f"{r['typed']} typed, {r['untyped']} untyped ({r['with_suggestions']} with a suggestion), "
                               f"{r['unmapped_values']} previous values to review")
        if Path("/run/reboot-required").exists():
            warn("reboot required", "updated system packages need a reboot (Admin Settings → Security & Access → Security → OS updates)")
