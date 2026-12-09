import { useEffect, useState } from "react";
import OcrTypes from "./OcrTypes";
import { OcrEngineStatus, OcrExistingData, OcrTest } from "./OcrEngines";
import DocumentTypesAdmin from "./DocumentTypes";
import { DeliveryHistory, NotificationTemplates } from "./NotificationTemplates";
import { api, formatBytes, formatDateTime } from "../../api";
import SettingsForm from "../../components/SettingsForm";
import AuthentikAdmin from "./Authentik";
import { CopyButton, HelpTip, Icon, Skeleton, useAsync, useToast } from "../../components/ui";
import type { Meta } from "../../types";

export function DocumentsPanel() {
  const toast = useToast();
  const meta = useAsync(() => api<Meta>("metadata"), []);
  const [kind, setKind] = useState("tag");
  const [name, setName] = useState("");
  const [ftype, setFtype] = useState("text");
  return (
    <div className="stack">
      <SettingsForm section="documents" title="Documents & folders" />
      <DocumentTypesAdmin />
      <div className="card">
        <h2>Tags, issuers and custom fields</h2>
        <p className="small muted">None of these are mandatory. Custom fields here can be added to any document as an additional detail; fields that belong to a type are set in its template above.</p>
        {meta.data ? (
          <div className="grid" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))" }}>
            <div><h3>Tags</h3><div className="row">{meta.data.tags.map((t) => <span key={t.id} className="badge">{t.name} <button className="icon-btn" style={{ minWidth: 18, minHeight: 18, padding: 0 }} aria-label={`Remove tag ${t.name}`} onClick={() => api(`metadata/tag/${t.id}`, { method: "DELETE" }).then(meta.reload)}>×</button></span>)}</div>
              <h3 style={{ marginTop: "1rem" }}>Custom fields</h3><ul className="small">{meta.data.fields.map((f) => <li key={f.key}>{f.label} ({f.type}{f.choices.length ? `: ${f.choices.join(", ")}` : ""})</li>)}</ul></div>
          </div>
        ) : <Skeleton />}
        <form className="row" onSubmit={(e) => { e.preventDefault(); api("metadata", { body: { kind, name, type: ftype } }).then(() => { setName(""); meta.reload(); toast("Added"); }).catch((x) => toast(x.message, "error")); }}>
          <select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value)} style={{ maxWidth: 170 }}><option value="tag">Tag</option><option value="correspondent">Issuer</option><option value="field">Custom field</option></select>
          <input aria-label="Name" type="text" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} style={{ maxWidth: 220 }} />
          {kind === "field" && <select aria-label="Field type" value={ftype} onChange={(e) => setFtype(e.target.value)} style={{ maxWidth: 140 }}>{["text", "date", "number", "boolean", "choice"].map((t) => <option key={t}>{t}</option>)}</select>}
          <button className="btn" disabled={!name}>Add</button>
        </form>
      </div>
    </div>
  );
}

function JobsCard() {
  const toast = useToast();
  const { data, reload } = useAsync(() => api<any>("jobs"), []);
  if (!data) return <Skeleton />;
  return (
    <div className="card">
      <h2>Processing queue <button className="btn small" onClick={reload}><Icon name="refresh" size={16} /> Refresh</button></h2>
      <p>{data.counts.queued} queued · {data.counts.running} running · {data.counts.failed} failed</p>
      <table className="responsive"><thead><tr><th>Job</th><th>Status</th><th>When</th><th /></tr></thead><tbody>
        {data.jobs.slice(0, 30).map((j: any) => (
          <tr key={j.id}><td>{j.kind}{j.error && <div className="small error-text" style={{ whiteSpace: "pre-wrap" }}>{j.error.split("\n")[0]}</div>}</td><td><span className={`badge ${j.status === "failed" ? "danger" : j.status === "done" ? "ok" : "neutral"}`}>{j.status}</span> <span className="small muted">×{j.attempts}</span></td>
            <td className="small">{formatDateTime(j.finished_at || j.created_at)}</td><td>{j.status === "failed" && <button className="btn small" onClick={() => api(`jobs/${j.id}/retry`, { method: "POST" }).then(() => { toast("Retrying"); reload(); })}>Retry</button>}</td></tr>
        ))}
      </tbody></table>
    </div>
  );
}

export function ProcessingPanel() {
  return <div className="stack"><OcrEngineStatus /><SettingsForm section="processing" title="OCR & processing" /><OcrTypes /><OcrExistingData /><OcrTest /><JobsCard /></div>;
}

function DeliveryProblems() {
  const { data } = useAsync(() => api<any>("notifications/problems"), []);
  if (!data) return null;
  return (
    <div className="card">
      <h2>Delivery problems</h2>
      {data.unconfigured.length > 0 && (
        <div className="alert warn">Critical notifications are set to use {data.unconfigured.map((u: any) => u.channel === "email" ? "Email" : "Telegram").join(" and ")}, which {data.unconfigured.length > 1 ? "are" : "is"} not configured yet (Admin Settings → Security & Access → Connections). Until then they are recorded as skipped and only delivered in-app — or remove the channel from “Channels for critical notifications”.</div>
      )}
      {data.people.length === 0 ? <p className="muted">Every active person can receive the required notifications.</p> : (
        <>
          <p className="small muted">These people would miss required (critical or reminder) notifications on some channels. Messages for them are recorded as “skipped” with the reason — never as sent.</p>
          <table className="responsive"><thead><tr><th>Person</th><th>Problem</th></tr></thead><tbody>
            {data.people.map((p: any) => <tr key={p.username}><td>{p.user}</td><td>{p.problems.map((x: any) => <div key={x.channel} className="small">{x.channel}: {x.issue}</div>)}</td></tr>)}
          </tbody></table>
        </>
      )}
      {data.skipped_messages > 0 && <p className="small muted">{data.skipped_messages} external message(s) were skipped in total; see Delivery history.</p>}
    </div>
  );
}

export function NotificationsAdmin() {
  const toast = useToast();
  return (
    <div className="stack">
      <SettingsForm section="notifications" title="Notification policy">
        <div className="alert small">Expiry reminders go to the document owner and the head of their reminder group (plus delegates with “receive reminders”), once per threshold, and stop after the expiry day. Only confirmed expiry dates count. Critical notifications cannot be turned off by family members; everything else is chosen by each person under My account → Notifications.</div>
      </SettingsForm>
      <DeliveryProblems />
      <DeliveryHealth />
      <NotificationTemplates />
      <div className="card row between">
        <div><h2>Reminder check</h2><p className="small muted">Reminders are checked daily at the send time. Run the check now to queue due reminders and deliver waiting messages.</p></div>
        <button className="btn" onClick={() => api("notifications/run", { method: "POST" }).then((r) => toast(`${r.reminders} reminder(s) queued, ${r.sent} delivered`))}>Run reminder check now</button>
      </div>
      <DeliveryHistory />
    </div>
  );
}

const STATUS_BADGE: Record<string, string> = { connected: "ok", configured: "ok", disabled: "neutral", available_not_configured: "neutral",
  degraded: "warn", reconnect_required: "warn", not_installed: "neutral" };
const PROVIDER_ICON: Record<string, string> = { in_app: "🔔", email: "✉️", telegram: "✈️", push: "📱", discord: "💬", whatsapp: "🟢" };
const PROVIDER_HELP: Record<string, string> = { in_app: "notifications", email: "smtp#setup", telegram: "telegram#setup", push: "notifications#push",
  discord: "discord", whatsapp: "whatsapp-personal" };

/** Every notification provider as one card: purpose, scope, status, configure, Learn more (Change Set U). */
function ProviderOverview() {
  const d = useAsync<any>(() => api("admin/connections"), []);
  useEffect(() => { const h = () => d.reload(); window.addEventListener("pd:settings-saved", h); return () => window.removeEventListener("pd:settings-saved", h); }, []);
  if (!d.data) return <Skeleton lines={3} />;
  return (
    <section className="card">
      <h2>Notification providers</h2>
      <div className="provider-grid">
        {d.data.providers.map((p: any) => (
          <article key={p.key} className="provider-card" data-provider={p.key}>
            <div className="row" style={{ gap: 8, alignItems: "center" }}><span className="provider-icon" aria-hidden="true">{PROVIDER_ICON[p.key]}</span><strong>{p.name}</strong>
              <span className={`badge ${STATUS_BADGE[p.status] || "neutral"}`} data-status={p.status}>{p.label}</span></div>
            <p className="small muted">{p.purpose}</p>
            <div className="row small" style={{ gap: 6, flexWrap: "wrap" }}>
              <span className="badge neutral">{p.scope === "system" ? "System · Admin" : "Personal · each person"}</span>
              {p.experimental && <span className="badge warn">Experimental · Unofficial · Self-hosted</span>}
              {p.people != null && <span className="muted">{p.connected}/{p.people} connected{p.failing ? ` · ${p.failing} failing` : ""}{p.reconnect ? ` · ${p.reconnect} need relinking` : ""}</span>}
            </div>
            <div className="row" style={{ gap: 6, marginTop: ".4rem" }}>
              {p.key !== "in_app" && <a className="btn small" href={p.key === "push" ? "/settings/notifications" : `#conn-${p.key}`}>Configure</a>}
              <a className="small" href={`/help/${PROVIDER_HELP[p.key]}`}>Learn more</a>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function DiscordAdmin() {
  return (
    <div id="conn-discord">
      <SettingsForm keys={["discord.enabled"]} title="Discord">
        <p className="small muted">Uses official Discord webhooks. Each person adds their own webhook under My account → Notifications; it is stored encrypted and never shown again in full. Turning Discord off stops delivery for everyone and keeps the saved webhooks. <a href="/help/discord">Learn more</a></p>
      </SettingsForm>
    </div>
  );
}

function WhatsAppAdmin() {
  const toast = useToast();
  const d = useAsync<any>(() => api("admin/connections"), []);
  useEffect(() => { const h = () => d.reload(); window.addEventListener("pd:settings-saved", h); return () => window.removeEventListener("pd:settings-saved", h); }, []);
  const svc = d.data?.providers.find((p: any) => p.key === "whatsapp")?.service;
  const yes = (v: any) => (v === true ? "Yes" : v === false ? "No" : "Unknown");
  return (
    <div id="conn-whatsapp">
      <SettingsForm keys={["whatsapp.enabled", "whatsapp.bridge_url"]} title="WhatsApp Personal">
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}><span className="badge warn">Experimental</span><span className="badge neutral">Unofficial</span><span className="badge neutral">Self-hosted</span></div>
        <div className="callout experimental">Links each person's own WhatsApp account as a linked device (like WhatsApp Web) and sends them their Personal DM notifications. It is not the WhatsApp Business Platform or API, and it is not supported or endorsed by WhatsApp or Meta; WhatsApp may disconnect linked devices at any time. Keep Email or Telegram as a fallback. <a href="/help/whatsapp-personal">Learn more</a></div>
        {!svc ? <Skeleton lines={3} /> : (
          <div className="stack" style={{ gap: ".4rem" }}>
            <div className="row" style={{ gap: 8, alignItems: "center" }}>
              <strong>Bridge service:</strong> <span className={`badge ${svc.state === "healthy" ? "ok" : svc.state === "ready_disabled" ? "neutral" : svc.state === "not_installed" ? "neutral" : "warn"}`} data-bridge-state={svc.state}>{svc.label}</span>
              <button type="button" className="btn small" onClick={() => { d.reload(); toast("Checking the bridge…"); }}>Check again</button>
            </div>
            <table className="table kv-table small"><tbody>
              <tr><th scope="row">Installed</th><td>{yes(svc.installed)}</td></tr>
              <tr><th scope="row">systemd service</th><td>{svc.service}</td></tr>
              <tr><th scope="row">Reachable from Personal DM</th><td>{svc.reachable ? "Yes (127.0.0.1)" : `No${svc.detail ? ` — ${svc.detail}` : ""}`}</td></tr>
              <tr><th scope="row">Bridge version</th><td>{svc.version || "—"}{svc.pinned && svc.version && svc.version !== svc.pinned ? ` (tested: ${svc.pinned})` : ""}</td></tr>
              <tr><th scope="row">Protocol</th><td>{svc.protocol ?? "—"} (expected {svc.expected_protocol})</td></tr>
              <tr><th scope="row">Compatibility</th><td>{svc.reachable ? (svc.protocol_ok ? (svc.tested ? "Compatible (tested version)" : "Protocol compatible, version not tested") : "Incompatible") : "—"}</td></tr>
              <tr><th scope="row">Update</th><td>{svc.update_available ? <>Tested version {svc.pinned} available: <code>sudo personaldocs whatsapp-bridge update</code></> : svc.reachable ? "Up to date" : "—"}</td></tr>
              <tr><th scope="row">Linked people</th><td>{svc.sessions ? Object.entries(svc.sessions).map(([k, v]) => `${v} ${k}`).join(", ") || "none" : "—"}</td></tr>
              <tr><th scope="row">Last check</th><td>{svc.checked_at ? formatDateTime(svc.checked_at) : "—"}{svc.last_ok && svc.state !== "healthy" && svc.state !== "ready_disabled" ? ` · last healthy ${formatDateTime(svc.last_ok)}` : ""}</td></tr>
            </tbody></table>
            <WhatsAppDiagnostics svc={svc} />
            {svc.state === "not_installed" && <p className="small">Install the bridge on the server first: <code>sudo personaldocs whatsapp-bridge install</code>, then turn WhatsApp Personal on here.</p>}
            {svc.state === "ready_disabled" && <p className="small">The bridge is installed and running. Turn on <strong>WhatsApp Personal</strong> above and save: each person can then link their phone under My account → Notifications at once (no restart needed).</p>}
            {(svc.state === "stopped" || svc.state === "unavailable") && <p className="small">Start or repair it on the server: <code>sudo systemctl start personaldocs-whatsapp</code> or <code>sudo personaldocs whatsapp-bridge install</code>. Other channels are not affected.</p>}
          </div>
        )}
      </SettingsForm>
    </div>
  );
}

const DIAG_LABEL: Record<string, string> = { dns: "DNS (web.whatsapp.com)", network: "Outbound HTTPS / WebSocket", clock: "System time (NTP)", storage: "Session storage writable" };
const okText = (c: any) => (c?.ok === true ? "OK" : c?.ok === false ? "Problem" : "Unknown");

/** Main administrator: safe diagnostics (no QR payloads, credentials, numbers or messages), Restart Bridge and the
 *  compatibility/update state. Updates are never installed automatically. */
function WhatsAppDiagnostics({ svc }: { svc: any }) {
  const toast = useToast();
  const [d, setD] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const run = () => { setBusy(true); api<any>("admin/whatsapp").then((r) => setD(r.diagnostics)).catch((e) => toast(e.message, "error")).finally(() => setBusy(false)); };
  const restart = () => { if (!window.confirm("Restart the WhatsApp bridge? Linked sessions are kept and resume by themselves.")) return;
    setBusy(true); api<any>("admin/whatsapp", { body: { action: "restart" } }).then((r) => toast(r.detail)).catch((e) => toast(e.message, "error")).finally(() => setBusy(false)); };
  return (
    <div className="stack" style={{ gap: ".4rem" }} id="wa-diagnostics">
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        <button type="button" className="btn small" disabled={busy || !svc.reachable} onClick={run}>Run Diagnostics</button> <HelpTip id="whatsapp.diagnostics" />
        <button type="button" className="btn small" disabled={busy || !svc.reachable} onClick={restart}>Restart Bridge</button>
        <span className="small muted">Check for Compatible Update: {svc.update_available ? <>tested version {svc.pinned} is available — install it with <code>sudo personaldocs whatsapp-bridge update</code> (sessions and settings are kept; <code>rollback</code> returns to the previous version)</> : svc.reachable ? "the installed bridge is the tested version" : "—"}</span>
      </div>
      {d && (
        <div className="stack" style={{ gap: ".4rem" }}>
          <table className="table kv-table small diag-table"><tbody>
            <tr><th scope="row">Bridge / library</th><td>{d.version} · {d.library} · Node.js {d.node}</td></tr>
            <tr><th scope="row">Tested / supported</th><td>{d.tested?.pinned} ({d.tested?.library}) — {d.compatible ? <span className="badge ok">Compatible</span> : <span className="badge danger">Compatibility Warning</span>}</td></tr>
            {Object.entries(DIAG_LABEL).map(([k, label]) => <tr key={k}><th scope="row">{label}</th><td data-diag={k}>{okText(d[k])}{d[k]?.error ? ` — ${d[k].error}` : ""}{k === "clock" && d.clock?.skew_s != null ? ` (difference ${d.clock.skew_s} s)` : ""}{k === "network" && d.network?.ms ? ` (${d.network.ms} ms)` : ""}</td></tr>)}
          </tbody></table>
          <div className="table-wrap"><table className="table small"><thead><tr><th>Person</th><th>State</th><th>QR age</th><th>Last pairing attempt</th><th>Failure stage / code</th></tr></thead>
            <tbody>{(d.sessions || []).length ? d.sessions.map((s: any, i: number) => <tr key={i}><td>{s.person}</td><td>{s.state}{s.stage ? ` · ${s.stage}` : ""}{s.verification ? ` · ${s.verification}` : ""}</td>
              <td>{s.qr_age_s != null ? `${s.qr_age_s} s` : "—"}</td><td>{s.last_pairing_at ? formatDateTime(s.last_pairing_at) : "—"}</td><td>{s.failure_stage || "—"}{s.error_code ? ` · ${s.error_code}` : ""}</td></tr>)
              : <tr><td colSpan={5} className="muted">No sessions in the bridge.</td></tr>}</tbody></table></div>
          <details><summary className="small">View sanitized bridge events ({(d.events || []).length})</summary>
            <ul className="small mono" style={{ maxHeight: 200, overflow: "auto" }}>{(d.events || []).slice().reverse().map((e: any, i: number) => <li key={i}>{formatDateTime(e.at)} · {e.person} · {e.what}{e.code ? ` (${e.code})` : ""}{e.stage ? ` at ${e.stage}` : ""}</li>)}</ul>
            <p className="small muted">State changes and status codes only: never QR codes, keys, phone numbers or message text.</p></details>
        </div>
      )}
    </div>
  );
}

export function ConnectionsPanel() {
  const toast = useToast();
  const connectors = useAsync(() => api<{ accounts: any[] }>("admin/email-connectors"), []);
  const test = (channel: string) => api("notifications/test", { body: { channel } }).then((r) => toast(r.detail)).catch((e) => toast(e.message, "error"));
  return (
    <div className="stack">
      <ProviderOverview />
      <div id="conn-email" />
      <SettingsForm keys={["smtp.enabled", "smtp.host", "smtp.port", "smtp.security", "smtp.username", "smtp.password", "smtp.from_address"]} title="Email (SMTP)">
        <button className="btn" onClick={() => test("email")}>Send test email to me</button>
      </SettingsForm>
      <div id="conn-telegram" />
      <SettingsForm keys={["telegram.enabled", "telegram.bot_token", "telegram.bot_username"]} title="Telegram">
        <button className="btn" onClick={() => test("telegram")}>Test connection</button>
      </SettingsForm>
      <DiscordAdmin />
      <WhatsAppAdmin />
      <div className="card">
        <h2>Personal email-import connectors</h2>
        <p className="small muted">Family members configure their own mailboxes. You can disable a malfunctioning connector; you never see its password.</p>
        {connectors.data?.accounts.length === 0 && <p className="muted">None configured.</p>}
        {connectors.data?.accounts.map((a) => (
          <div key={a.id} className="row between list-item"><span>{a.user} · {a.label} ({a.host}) {a.last_error && <span className="small error-text">{a.last_error}</span>}</span>
            <button className="btn small" onClick={() => api("admin/email-connectors", { body: { id: a.id, disabled: !a.disabled_by_admin } }).then(connectors.reload)}>{a.disabled_by_admin ? "Re-enable" : "Disable"}</button></div>
        ))}
      </div>
    </div>
  );
}

export function AuthPanel() {
  const diag = useAsync(() => api<any>("auth/google/diagnostics"), []);
  return (
    <div className="stack">
      <SettingsForm keys={["auth.session_days", "auth.reset_token_minutes", "auth.login_rate_limit"]} title="Passwords & sessions">
        <p className="small muted">Authenticator apps (TOTP) are optional for each person and configured in their own account. Administrator-issued passwords must be changed at first sign-in. A locked-out main administrator recovers with <code>personaldocs recover-admin</code> on the server console.</p>
      </SettingsForm>
      <SettingsForm keys={["google.enabled", "google.client_id", "google.client_secret"]} title="Google sign-in">
        {diag.data && (
          <div className="stack" style={{ marginTop: ".8rem" }}>
            <div><strong>Authorised redirect URI</strong> (register exactly this in Google Cloud Console):<div className="row"><code>{diag.data.callback_url}</code><CopyButton label="Callback URL" getValue={() => diag.data.callback_url} /></div></div>
            <ul className="small">{diag.data.checks.map((c: any) => <li key={c.name}>{c.ok ? "✅" : "❌"} {c.name}{c.detail ? ` — ${c.detail}` : ""}</li>)}</ul>
            <p className="small muted">{diag.data.note} <a href="/help/google">Google setup guide</a></p>
            <button className="btn small" onClick={diag.reload}>Re-run checks</button>
          </div>
        )}
      </SettingsForm>
      <AuthentikAdmin />
    </div>
  );
}

/** Integrity check (moved from the former Storage & NAS page to Security → Storage in Change Set V). */
export function IntegrityCard() {
  const toast = useToast();
  const integ = useAsync(() => api<any>("integrity"), []);
  const [plan, setPlan] = useState<string[] | null>(null);
  return (
    <div className="card" id="integrity">
      <h2>Integrity check</h2>
      <p className="small muted">Looks for missing or altered originals, broken version references and orphaned files. Repairs never delete originals or regenerate keys.</p>
      {integ.data?.report ? (
        <div>
          <p>Last check {formatDateTime(integ.data.report.checked_at)}: {integ.data.report.ok ? <span className="badge ok">No problems</span> : <span className="badge danger">{integ.data.report.problem_count} problems</span>} ({integ.data.report.versions} files)</p>
          {!integ.data.report.ok && <ul className="small">{integ.data.report.problems.slice(0, 20).map((p: any, i: number) => <li key={i}>{p.type.replace(/_/g, " ")} {p.path || p.document}</li>)}</ul>}
        </div>
      ) : <p className="muted">No check has run yet.</p>}
      <div className="row">
        <button className="btn" onClick={() => api("integrity", { body: { checksums: true } }).then(() => toast("Check queued — refresh in a moment"))}>Run full check</button>
        <button className="btn" onClick={() => api("integrity", { body: { repair: true } }).then((r) => setPlan(r.actions))}>Plan repairs</button>
        <button className="btn small" onClick={integ.reload}>Refresh</button>
      </div>
      {plan && (
        <div className="stack" style={{ marginTop: ".8rem" }}>
          {plan.length === 0 ? <p>Nothing to repair.</p> : <ul className="small">{plan.map((a, i) => <li key={i}>{a}</li>)}</ul>}
          {plan.some((a) => !a.startsWith("MANUAL")) && <button className="btn primary" onClick={() => api("integrity", { body: { repair: true, confirm: true } }).then(() => { toast("Safe repairs applied"); setPlan(null); integ.reload(); })}>Apply safe repairs</button>}
        </div>
      )}
    </div>
  );
}

export function ActivityPanel() {
  const [filter, setFilter] = useState({ action: "", outcome: "" });
  const [offset, setOffset] = useState(0);
  const log = useAsync(() => api<{ events: any[]; total: number }>("audit", { query: { ...filter, offset } }), [filter.action, filter.outcome, offset]);
  const health = useAsync(() => api<any>("admin/health"), []);
  return (
    <div className="stack">
      {health.data && (
        <div className="card">
          <h2>Health</h2>
          <div className="row">
            {Object.entries(health.data.services).map(([k, v]) => <span key={k} className={`badge ${v ? "ok" : "danger"}`}>{v ? "✓" : "✗"} {k}</span>)}
            {Object.entries(health.data.tools).map(([k, v]) => <span key={k} className={`badge ${v ? "ok" : "danger"}`}>{v ? "✓" : "✗"} {k}</span>)}
            <span className={`badge ${health.data.disk.low ? "danger" : "ok"}`}>Disk: {formatBytes(health.data.disk.free)} free of {formatBytes(health.data.disk.total)}</span>
            <span className={`badge ${health.data.jobs.failed ? "danger" : "ok"}`}>{health.data.jobs.failed} failed jobs</span>
          </div>
          <p className="small muted">Version {health.data.version} · public address {health.data.public_origin}. For a full redacted diagnostic run <code>personaldocs doctor</code> on the server.</p>
        </div>
      )}
      <SettingsForm section="activity" title="Retention" />
      <div className="card">
        <h2>Audit log</h2>
        <div className="row">
          <select aria-label="Event type" value={filter.action} onChange={(e) => { setOffset(0); setFilter({ ...filter, action: e.target.value }); }} style={{ maxWidth: 220 }}>
            <option value="">All events</option>{["auth", "document", "share", "permission", "family", "delegation", "backup", "recovery", "settings", "export", "offline", "import"].map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
          <select aria-label="Outcome" value={filter.outcome} onChange={(e) => { setOffset(0); setFilter({ ...filter, outcome: e.target.value }); }} style={{ maxWidth: 180 }}>
            <option value="">Any outcome</option><option value="success">Success</option><option value="failure">Failure</option><option value="denied">Denied</option>
          </select>
        </div>
        {log.data ? (
          <>
            <table className="responsive"><thead><tr><th>When</th><th>Who</th><th>Event</th><th className="hide-mobile">Details</th></tr></thead><tbody>
              {log.data.events.map((e) => <tr key={e.id}><td className="small">{formatDateTime(e.at)}</td><td>{e.actor}</td><td>{e.action} {e.outcome !== "success" && <span className="badge danger">{e.outcome}</span>}</td><td className="small muted hide-mobile">{e.target_type} {Object.keys(e.context || {}).length ? JSON.stringify(e.context) : ""} {e.ip}</td></tr>)}
            </tbody></table>
            <div className="row">{offset > 0 && <button className="btn small" onClick={() => setOffset(offset - 100)}>Newer</button>}{offset + 100 < log.data.total && <button className="btn small" onClick={() => setOffset(offset + 100)}>Older</button>}<span className="small muted">{log.data.total} events</span></div>
          </>
        ) : <Skeleton />}
        <p className="small muted">The audit log records actions without passwords, tokens, codes, full document numbers or document text. It is not tamper-proof against someone with root access to the server.</p>
      </div>
    </div>
  );
}


/** Notification Delivery Health: counts per channel only (no message text, addresses or secrets). */
function DeliveryHealth() {
  const h = useAsync<any>(() => api("notifications/health"), []);
  if (!h.data) return null;
  const b = h.data.whatsapp.bridge;
  return (
    <div className="card">
      <h2>Notification delivery health (last 7 days)</h2>
      <div className="table-wrap"><table className="table"><thead><tr><th>Channel</th><th>Delivered</th><th>Waiting</th><th>Fallback used</th><th>Failed</th><th>Not delivered</th></tr></thead>
        <tbody>{h.data.channels.map((c: any) => <tr key={c.channel}><td>{c.label}</td><td>{c.counts.sent || 0}</td><td>{(c.counts.pending || 0) + (c.counts.digest || 0)}</td><td>{c.counts.fallback || 0}</td><td>{c.counts.failed || 0}</td><td>{c.counts.skipped || 0}</td></tr>)}</tbody></table></div>
      <p className="small">{h.data.stuck > 0 ? <span className="badge danger">{h.data.stuck} message(s) waiting more than 6 hours</span> : <span className="badge ok">Queue moving</span>} · {h.data.fallbacks} fallback deliveries ·
        Discord: {h.data.discord_webhooks.total} webhook(s){h.data.discord_webhooks.broken ? `, ${h.data.discord_webhooks.broken} broken` : ""}</p>
      <h3>WhatsApp Personal bridge <span className="badge warn">Experimental</span></h3>
      <p className="small">{b.enabled ? <>Status: <strong>{b.label}</strong>{b.version && ` · version ${b.version}`} · tested version {b.pinned}{b.update_available && " · a tested update is available: run sudo personaldocs whatsapp-bridge update"}</> : "Off. Install with sudo personaldocs whatsapp-bridge install, then turn it on under Connections."}
        {b.enabled && ` · ${h.data.whatsapp.connected} of ${h.data.whatsapp.links} linked person(s) connected${h.data.whatsapp.reconnect_required ? `, ${h.data.whatsapp.reconnect_required} need to link again` : ""}`}</p>
      <p className="small muted"><a href="/help/notifications#delivery-health">Learn more</a></p>
    </div>
  );
}
