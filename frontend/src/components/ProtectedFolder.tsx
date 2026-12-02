import { useEffect, useState } from "react";
import { api, ApiError, csrf } from "../api";
import { useSession } from "../session";
import type { FolderNode } from "../types";
import { biometricLabel, getPasskey, passkeyErrorMessage, passkeysSupported } from "../webauthn";
import { Icon } from "./ui";

/** Lock every protected folder on this device again (the app calls this when it goes to the background). The
 * request survives the page being hidden or closed (keepalive). */
export function lockProtectedFolders(folder?: string) {
  try {
    fetch("/api/folders/lock", { method: "POST", credentials: "same-origin", keepalive: true,
      headers: { "Content-Type": "application/json", "X-CSRFToken": csrf(), "X-PD-Background": "1" }, body: JSON.stringify(folder ? { folder } : {}) })
      .then(() => window.dispatchEvent(new Event("pd:folders-locked"))).catch(() => undefined);
  } catch { /* offline */ }
}

/** Installed once (Layout): protected folders lock as soon as the app or tab goes to the background. */
export function useAutoLock(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    const hidden = () => { if (document.visibilityState === "hidden" && sessionStorage.getItem("pd-unlocked")) { sessionStorage.removeItem("pd-unlocked"); lockProtectedFolders(); } };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", hidden);
    return () => { document.removeEventListener("visibilitychange", hidden); window.removeEventListener("pagehide", hidden); };
  }, [enabled]);
}

/** Shown instead of a protected folder's contents while it is locked on this device. */
export function UnlockPanel({ folder, onUnlocked }: { folder: FolderNode; onUnlocked: () => void }) {
  const { session } = useSession();
  const [pw, setPw] = useState("");
  const [code, setCode] = useState("");
  const [needCode, setNeedCode] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const label = biometricLabel();
  const hasPasskey = (session?.user?.passkey_count || 0) > 0 && passkeysSupported();
  const done = (r: any) => {
    try { sessionStorage.setItem("pd-unlocked", "1"); } catch { /* ignore */ }
    window.setTimeout(() => window.dispatchEvent(new Event("pd:folders-locked")), (r.minutes || 5) * 60_000 + 1000);
    onUnlocked();
  };
  const withPasskey = async () => {
    setErr(""); setBusy(true);
    try {
      const options = await api(`folders/${folder.id}/unlock`, { body: { step: "options" } });
      const credential = await getPasskey(options);
      done(await api(`folders/${folder.id}/unlock`, { body: { credential } }));
    } catch (x: any) { setErr(x instanceof ApiError ? x.message : passkeyErrorMessage(x)); } finally { setBusy(false); }
  };
  const withPassword = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(""); setBusy(true);
    try { done(await api(`folders/${folder.id}/unlock`, { body: { password: pw, code: code.replace(/[\s-]/g, "") } })); }
    catch (x: any) { if (x.data?.code === "totp_required") setNeedCode(true); setErr(x.message); } finally { setBusy(false); }
  };
  useEffect(() => { setPw(""); setCode(""); setErr(""); setNeedCode(false); }, [folder.id]);
  return (
    <div className="protected-panel" data-protected-panel={folder.id}>
      <div className="protected-icon" aria-hidden="true"><Icon name="lock" size={34} /></div>
      <h2>{folder.name} is protected</h2>
      <p className="muted">Confirm it's you to open it on this device. It locks again after a few minutes, when the app goes to the background or when you sign out.</p>
      {err && <div className="alert error" role="alert">{err}</div>}
      {hasPasskey && <button className="btn primary" disabled={busy} onClick={withPasskey} data-unlock-passkey><Icon name="shield" size={16} /> Unlock with {label}</button>}
      <form className="stack" onSubmit={withPassword} style={{ width: "100%", maxWidth: 340 }}>
        {hasPasskey && <div className="small muted" style={{ textAlign: "center" }}>or use your password</div>}
        <div className="field"><label htmlFor={`unlock-pw-${folder.id}`}>Password</label>
          <input id={`unlock-pw-${folder.id}`} type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} /></div>
        {needCode && <div className="field"><label htmlFor={`unlock-code-${folder.id}`}>Authenticator code</label>
          <input id={`unlock-code-${folder.id}`} name="one-time-code" type="text" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} /></div>}
        <button className={`btn ${hasPasskey ? "" : "primary"}`} disabled={!pw || busy}>Unlock with password</button>
      </form>
    </div>
  );
}
