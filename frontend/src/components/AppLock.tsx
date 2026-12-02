import { useEffect, useState } from "react";
import { api, ApiError, csrf, installedApp } from "../api";
import { useSession } from "../session";
import { biometricLabel, getPasskey, passkeyErrorMessage, passkeysSupported } from "../webauthn";
import { Icon } from "./ui";

/** The open app tells the server once a minute that it is in front of the person (only while the page is visible),
 * so the app lock's clock runs only while it is in the background. Not counted as activity in Active Sessions. */
function ping(presence: boolean): Promise<boolean> {
  const headers: Record<string, string> = { Accept: "application/json", "X-PD-Background": "1", "X-CSRFToken": csrf() };
  if (presence) headers["X-PD-Presence"] = "1";
  if (installedApp()) headers["X-PD-Display"] = "standalone";
  return fetch("/api/auth/applock", { credentials: "same-origin", headers })
    .then(async (r) => (r.status === 423 ? true : r.ok ? !!(await r.json()).locked : false)).catch(() => false);
}

/** App lock (Change Set AC): a full-screen lock that only Face ID / fingerprint / device PIN (passkey) or the password
 * removes. The server refuses everything else meanwhile (423), so hiding this screen would not show any data. */
export default function AppLock() {
  const { session } = useSession();
  const cfg = session?.app_lock;
  const user = session?.user;
  const [locked, setLocked] = useState(!!cfg?.locked);
  const [curtain, setCurtain] = useState(false);
  useEffect(() => setLocked(!!cfg?.locked), [cfg?.locked]);
  useEffect(() => {
    const onLocked = () => setLocked(true);
    window.addEventListener("pd:app-locked", onLocked);
    return () => window.removeEventListener("pd:app-locked", onLocked);
  }, []);
  useEffect(() => {
    if (!user || !cfg || cfg.mode === "off") return;
    const tick = window.setInterval(() => { if (document.visibilityState === "visible" && !locked) ping(true).then((l) => l && setLocked(true)); }, 60_000);
    const vis = () => {
      if (document.visibilityState === "hidden") setCurtain(true); // also keeps documents out of the app switcher picture
      else ping(false).then((l) => { if (l) setLocked(true); setCurtain(false); });
    };
    document.addEventListener("visibilitychange", vis);
    return () => { window.clearInterval(tick); document.removeEventListener("visibilitychange", vis); };
  }, [user?.id, cfg?.mode, locked]);
  if (!user || (!locked && !curtain)) return null;
  if (!locked) return <div className="app-curtain" aria-hidden="true" />;
  return <LockScreen name={user.display_name} hasPasskey={(user.passkey_count || 0) > 0 && passkeysSupported()} />;
}

function LockScreen({ name, hasPasskey }: { name: string; hasPasskey: boolean }) {
  const [pw, setPw] = useState("");
  const [code, setCode] = useState("");
  const [needCode, setNeedCode] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const label = biometricLabel();
  const done = () => window.location.reload(); // every screen loads again with the session unlocked
  const withPasskey = async () => {
    setErr(""); setBusy(true);
    try {
      const options = await api("auth/applock", { body: { step: "options" } });
      await api("auth/applock", { body: { credential: await getPasskey(options) } });
      done();
    } catch (x: any) { setErr(x instanceof ApiError ? x.message : passkeyErrorMessage(x)); } finally { setBusy(false); }
  };
  const withPassword = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(""); setBusy(true);
    try { await api("auth/applock", { body: { password: pw, code: code.replace(/[\s-]/g, "") } }); done(); }
    catch (x: any) { if (x.data?.code === "totp_required") setNeedCode(true); setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <div className="app-lock" role="dialog" aria-modal="true" aria-labelledby="app-lock-title" data-app-lock>
      <div className="app-lock-box">
        <div className="protected-icon" aria-hidden="true"><Icon name="lock" size={34} /></div>
        <h1 id="app-lock-title">Locked</h1>
        <p className="muted">Welcome back, {name}. Confirm it's you to continue.</p>
        {err && <div className="alert error" role="alert">{err}</div>}
        {hasPasskey && <button className="btn primary" disabled={busy} onClick={withPasskey} autoFocus data-applock-passkey><Icon name="shield" size={16} /> Unlock with {label}</button>}
        <form className="stack" onSubmit={withPassword} style={{ width: "100%" }}>
          <div className="field"><label htmlFor="applock-pw">Password</label>
            <input id="applock-pw" type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus={!hasPasskey} /></div>
          {needCode && <div className="field"><label htmlFor="applock-code">Authenticator code</label>
            <input id="applock-code" name="one-time-code" type="text" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} /></div>}
          <button className={`btn ${hasPasskey ? "" : "primary"}`} disabled={!pw || busy}>Unlock with password</button>
        </form>
        <button className="btn ghost small" onClick={() => api("auth/logout", { method: "POST" }).finally(() => { window.location.href = "/login"; })}>Sign out</button>
      </div>
    </div>
  );
}
