import type React from "react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, ApiError, safeNext } from "../api";
import { Icon } from "../components/ui";
import { useSession } from "../session";
import { forgetAccount, knownAccounts, rememberAccount, type KnownAccount } from "../knownAccounts";
import { biometricLabel, conditionalMediationAvailable, devicePasskey, getPasskey, passkeyErrorMessage, passkeysSupported } from "../webauthn";
import PasskeysCard from "../components/Passkeys";
import LoginArt from "../components/LoginArt";
import { Reauth } from "../components/Reauth";

const GOOGLE_ERRORS: Record<string, string> = {
  google_disabled: "Google sign-in is not enabled.",
  google_unlinked: "This Google account is not linked to a family account. Sign in with your password, then link Google in My account.",
  google_denied: "Google sign-in was cancelled.",
  google_state: "The Google sign-in attempt expired or was tampered with. Please try again.",
  google_invalid: "Google's response could not be verified. Please try again or contact your administrator.",
  authentik_disabled: "Sign-in with authentik is not enabled.",
  authentik_unavailable: "authentik cannot be reached right now. Sign in with your password instead.",
  authentik_unlinked: "This authentik account is not linked to a family account. Sign in with your password, then link authentik in My account → Password & security.",
  authentik_denied: "Sign-in with authentik was cancelled.",
  authentik_state: "The authentik sign-in attempt expired or was tampered with. Please try again.",
  authentik_invalid: "authentik's response could not be verified. Please try again or contact your administrator.",
  account_disabled: "This account is disabled. Ask your family administrator.",
  sign_in_first: "Please sign in first.",
};

export type Palette = Partial<Record<"scheme" | "bg" | "surface" | "ink" | "ink_soft" | "heading" | "muted" | "brand" | "brand_ink" | "brand_soft" | "line" | "input_bg" | "link", string>>;
export type Device = "desktop" | "tablet" | "mobile";
export interface LoginBranding {
  design: string; title: string; tagline: string; overlay: number; position: string; wallpaper: string | null; logo: string | null; has_wallpaper?: boolean;
  design_id?: number; design_name?: string; focal?: [number, number]; wallpapers?: Record<Device, string | null> | null; palette?: Palette | null;
}

/** A design's colours as theme tokens, applied to the sign-in page (and its previews) only (Change Set W). */
export function paletteStyle(p?: Palette | null): React.CSSProperties {
  if (!p || !p.bg) return {};
  const v: Record<string, string> = {
    "--bg": p.bg!, "--surface": p.surface || p.bg!, "--surface-elevated": p.surface || p.bg!, "--surface-2": p.input_bg || p.bg!,
    "--ink": p.ink!, "--ink-soft": p.ink_soft || p.ink!, "--heading-strong": p.heading || p.ink!, "--muted": p.muted || p.ink!,
    "--brand": p.brand!, "--brand-ink": p.brand_ink!, "--brand-soft": p.brand_soft || p.bg!, "--brand-softer": p.brand_soft || p.bg!,
    "--accent": p.link || p.brand!, "--line": p.line!, "--border": p.line!, "--input-bg": p.input_bg || p.bg!,
    "--input-bg-focus": p.input_bg || p.bg!, "--btn-bg": p.surface || p.bg!, "colorScheme": p.scheme === "dark" ? "dark" : "light",
  };
  return v as React.CSSProperties;
}

/** Sign-in layout: light wallpaper on the left, the sign-in panel on the right. On phones the wallpaper becomes a
 *  short banner so the form comes first. Sign-in behaves identically with every design. */
/** Static picture of the sign-in panel, used by the previews in Admin Settings → General → Overview & sign-in (same layout as the real page). */
export function SignInPanelPreview({ b, compact }: { b: LoginBranding; compact?: boolean }) {
  const { session } = useSession();
  return (
    <div className={`fake-form${compact ? " compact" : ""}`} aria-hidden="true">
      <strong className="ff-title">Sign in</strong>
      <span className="ff-label">Email or username</span><div className="ff-input" />
      <span className="ff-label">Password</span><div className="ff-input" />
      <div className="btnlike">Sign in</div>
      <span className="ff-or">or</span>
      {session?.passkeys_enabled !== false && <div className="ff-input ff-passkey">Continue with Passkey</div>}
      {session?.google_enabled && <div className="ff-input">Sign in with Google</div>}
      {session?.authentik?.enabled && <div className="ff-input">{session.authentik.label || "Sign in with authentik"}</div>}
      <span className="ff-foot">{b.title}</span>
    </div>
  );
}

/** Wallpaper: the Desktop / Tablet / Mobile version for the screen width (``device`` forces one in previews), cropped
 *  around the focal point and never stretched (``background-size: cover``). */
function Wallpaper({ b, device }: { b: LoginBranding; device?: Device }) {
  const w = b.wallpapers;
  const pos = b.focal ? `${Math.round(b.focal[0] * 100)}% ${Math.round(b.focal[1] * 100)}%` : (b.position || "center");
  if (w && (w.desktop || w.tablet || w.mobile)) {
    const url = (k: Device) => `url(${w[k] || w.desktop})`;
    const style = device ? { backgroundImage: url(device), backgroundPosition: pos }
      : ({ "--wall-desktop": url("desktop"), "--wall-tablet": url("tablet"), "--wall-mobile": url("mobile"), backgroundPosition: pos } as React.CSSProperties);
    return <div className={`auth-wallpaper${device ? "" : " responsive"}`} data-variant={device || "auto"} style={style} />;
  }
  return <div className="auth-wallpaper" style={{ backgroundImage: `url(${b.wallpaper})`, backgroundPosition: pos }} />;
}

export function AuthWallpaper({ b, preview, device }: { b: LoginBranding; preview?: boolean; device?: Device }) {
  return (
    <section className={`auth-art design-${b.design}${preview ? " preview" : ""}`} aria-hidden={preview ? undefined : true} aria-label={preview ? "Sign-in page preview" : undefined}>
      {b.wallpaper || b.wallpapers ? <Wallpaper b={b} device={device} /> : <LoginArt design={b.design} />}
      {b.overlay > 0 && <div className="auth-overlay" style={{ opacity: b.overlay / 100 }} />}
      <div className="auth-brand">
        <div className="brand">{b.logo ? <img src={b.logo} alt="" className="auth-logo" /> : <img src="/icon.svg" alt="" width={40} height={40} className="brand-mark" />}</div>
        <h1>{b.title}</h1>
        {b.tagline && <p className="auth-tagline">{b.tagline}</p>}
      </div>
      <p className="small auth-foot">Hosted on your own server.</p>
    </section>
  );
}

export const DEFAULT_BRANDING: LoginBranding = { design: "minimal", title: "Personal Documents Management System", tagline: "Your family documents, safely in one place.", overlay: 0, position: "center", wallpaper: null, logo: null };

/** The sign-in pages always use this theme. A person's app theme (Dark, Glass…) is a signed-in preference and must not
 *  change the pre-authentication page or its previews in Admin Settings → General → Overview & sign-in (Change Set U). */
export const SIGNIN_THEME = "green";

export function AuthFrame({ children }: { children: ReactNode }) {
  const { session } = useSession();
  const b: LoginBranding = session?.login || { ...DEFAULT_BRANDING, title: session?.app_name || DEFAULT_BRANDING.title };
  return (
    <div className="auth" data-theme={SIGNIN_THEME} data-design={b.design_id || ""} data-scheme={b.palette?.scheme || "default"} style={paletteStyle(b.palette)}>
      <AuthWallpaper b={b} />
      <section className="auth-form">{children}</section>
    </div>
  );
}

/** Simple authentik-style mark (local SVG, no external image). */
export function AuthentikLogo() {
  return (
    <svg className="authentik-logo" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="2" y="2" width="20" height="20" rx="5" fill="#fd4b2d" />
      <path d="M7 16.5 11.2 6.5h1.6L17 16.5h-2.2l-.9-2.3H10l-.9 2.3H7zm3.7-4.1h2.6L12 9.1l-1.3 3.3z" fill="#fff" />
    </svg>
  );
}

/** The sign-in card: a header bar (optional back arrow) and a body (Change Set AD; style of the reference design). */
export function AuthCard({ title, onBack, backLabel = "Back", className = "", children }: { title: string; onBack?: () => void; backLabel?: string; className?: string; children: ReactNode }) {
  return (
    <div className={`lx-card ${className}`}>
      <div className="lx-head">
        {onBack && <button type="button" className="lx-back" aria-label={backLabel} onClick={onBack}><Icon name="left" size={16} /></button>}
        <h1>{title}</h1>
      </div>
      <div className="lx-body">{children}</div>
    </div>
  );
}

type LoginTab = "passkey" | "password";
type Phase = "form" | "signing" | "success";

export function Login() {
  const { session, refresh } = useSession();
  const nav = useNavigate();
  const [params] = useSearchParams();
  const [step, setStep] = useState<"password" | "totp">(params.get("step") === "totp" || session?.pending_2fa ? "totp" : "password");
  const canPasskey = passkeysSupported();
  const passwordless = !!session?.passwordless_enabled;
  // accounts this browser remembers ("Remember me"): picked on the Passkey tab, so only their passkeys are asked for
  const [accounts, setAccounts] = useState<KnownAccount[]>(() => knownAccounts());
  const [picked, setPicked] = useState<string>(() => knownAccounts()[0]?.id || "other");
  // Passkey first on a device that already has one (it used or created a passkey here, or remembers an account
  // that has one); otherwise Password
  const [tab, setTab] = useState<LoginTab>(passwordless && canPasskey && (devicePasskey() || knownAccounts().some((a) => a.passkeys.length)) ? "passkey" : "password");
  const [phase, setPhase] = useState<Phase>("form");
  const [switched, setSwitched] = useState(false); // fade the panel only after a tab switch
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(true);
  const [code, setCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [error, setError] = useState(GOOGLE_ERRORS[params.get("error") || ""] || "");
  const [busy, setBusy] = useState(false);
  const [methods, setMethods] = useState<string[]>(session?.pending_methods || ["totp", "recovery"]);
  const autofill = useRef<AbortController | null>(null);
  const pending = useRef<AbortController | null>(null);
  const showTabs = passwordless && step === "password";
  const activeTab: LoginTab = showTabs ? tab : "password";

  const stopAutofill = () => { autofill.current?.abort(); autofill.current = null; };
  // Passkey autofill: the browser lists saved passkeys under the username field (conditional mediation). Picking one
  // signs in without a password; the Passkey tab does the same for browsers without autofill.
  const startAutofill = async () => {
    if (!passwordless || !canPasskey || step !== "password" || activeTab !== "password" || !(await conditionalMediationAvailable())) return;
    stopAutofill();
    const ctrl = new AbortController();
    autofill.current = ctrl;
    try {
      const options = await api("auth/passkey/options", { body: { purpose: "passwordless" } });
      const credential = await getPasskey(options, { mediation: "conditional", signal: ctrl.signal });
      setPhase("signing");
      await api("auth/passkey/verify", { body: { purpose: "passwordless", credential } });
      await done();
    } catch (err: any) {
      if (ctrl.signal.aborted || err?.name === "AbortError") return;
      setPhase("form");
      // Autofill runs in the background before the person does anything: a browser that cannot offer it (for example
      // no discoverable-passkey support) must not greet them with an error. Server answers are still shown.
      if (err instanceof ApiError) setError(err.message);
    }
  };
  useEffect(() => { startAutofill(); return stopAutofill; }, [passwordless, step, activeTab]);

  const passkey = async (purpose: "2fa" | "passwordless", credentials?: string[]) => {
    stopAutofill();
    setError("");
    setPhase("signing");
    const ctrl = new AbortController();
    pending.current = ctrl;
    try {
      const options = await api("auth/passkey/options", { body: { purpose, ...(credentials?.length ? { credentials } : {}) } });
      const credential = await getPasskey(options, { signal: ctrl.signal });
      await api("auth/passkey/verify", { body: { purpose, credential } });
      await done(purpose === "passwordless" ? true : remember);
    } catch (err: any) {
      setPhase("form");
      if (!ctrl.signal.aborted) setError(err instanceof ApiError ? err.message : passkeyErrorMessage(err));
    } finally {
      pending.current = null;
    }
  };
  const cancel = () => { pending.current?.abort(); setPhase("form"); };

  const done = async (keep: boolean = remember) => {
    setPhase("success");
    const [s] = await Promise.all([refresh(), new Promise((r) => setTimeout(r, 650))]); // let the check mark show
    rememberAccount((s as any)?.user, keep, devicePasskey());
    nav(safeNext(params.get("next")), { replace: true });
  };
  const account = accounts.find((a) => a.id === picked);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (step === "password") {
        const r = await api<{ status: string; methods?: string[] }>("auth/login", { body: { username, password, remember } });
        if (r.status === "totp_required" || r.status === "second_factor_required") {
          const m = r.methods || ["totp"];
          setMethods(m);
          setUseRecovery(!m.includes("totp") && !m.includes("passkey") && m.includes("recovery"));
          setStep("totp");
        } else await done();
      } else {
        // Codes may be pasted with spaces or dashes (password managers, authenticator apps).
        await api("auth/totp", { body: useRecovery ? { recovery_code: code.trim() } : { code: code.replace(/[\s-]/g, "") } });
        await done();
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (phase === "success") return (
    <AuthFrame><AuthCard title="Welcome back">
      <div className="lx-ok" aria-hidden="true"><Icon name="check" size={40} /></div>
      <p className="lx-center" role="status">Signed in — opening your documents…</p>
    </AuthCard></AuthFrame>
  );
  if (phase === "signing") return (
    <AuthFrame><AuthCard title="Signing in" onBack={cancel} backLabel="Cancel">
      <div className="lx-spin" aria-hidden="true"><Icon name="key" size={30} /></div>
      <p className="lx-center" role="status">Confirm with {biometricLabel()}…</p>
      <button type="button" className="btn lx-wide" onClick={cancel}>Cancel</button>
    </AuthCard></AuthFrame>
  );
  const others = (
    <>
      {session?.authentik?.enabled && (
        <a className="btn authentik-btn lx-wide" href="/api/auth/authentik/start?mode=login">
          {session.authentik.show_logo && <AuthentikLogo />}{session.authentik.label}
        </a>
      )}
      {session?.google_enabled && <a className="btn lx-wide" href="/api/auth/google/start?mode=login">Sign in with Google</a>}
    </>
  );
  const hasOthers = !!(session?.authentik?.enabled || session?.google_enabled);
  return (
    <AuthFrame>
      {step === "password" ? (
        <AuthCard title="Sign in" className={switched ? "lx-switched" : ""}>
          {showTabs && (
            <div className="lx-tabs" role="tablist" aria-label="How to sign in" data-tab={activeTab}>
              <span className="lx-pill" aria-hidden="true" />
              <button type="button" role="tab" id="tab-password" aria-controls="panel-password" aria-selected={activeTab === "password"} className="lx-tab" onClick={() => { setTab("password"); setSwitched(true); setError(""); }}>
                <Icon name="mail" size={16} /> Password
              </button>
              <button type="button" role="tab" id="tab-passkey" aria-controls="panel-passkey" aria-selected={activeTab === "passkey"} className="lx-tab" onClick={() => { setTab("passkey"); setSwitched(true); setError(""); }}>
                <Icon name="key" size={16} /> Passkey
              </button>
            </div>
          )}
          {error && <div className="alert error" role="alert">{error}</div>}
          {activeTab === "passkey" ? (
            <div className="lx-panel" role="tabpanel" id="panel-passkey" aria-labelledby="tab-passkey" key="passkey">
              <div className="lx-tile" aria-hidden="true"><Icon name="fingerprint" size={36} /></div>
              <p className="lx-center">Sign in quickly with a passkey —<br />Face ID, fingerprint or your device PIN.</p>
              {accounts.length > 0 && (
                <div className="lx-accounts" role="radiogroup" aria-label="Account">
                  {accounts.map((a) => (
                    <div key={a.id} className={`lx-account ${picked === a.id ? "on" : ""}`}>
                      <label className="lx-account-pick">
                        <input type="radio" name="account" checked={picked === a.id} onChange={() => setPicked(a.id)} />
                        <span className="avatar sm" style={{ background: a.avatar_color || "var(--brand)" }} aria-hidden="true">{a.initials}</span>
                        <span className="lx-account-name"><strong>{a.display_name}</strong><span>{a.username}</span></span>
                      </label>
                      <button type="button" className="icon-btn lx-account-forget" aria-label={`Forget ${a.display_name} on this device`} title="Forget on this device"
                        onClick={() => { forgetAccount(a.id); const left = knownAccounts(); setAccounts(left); if (picked === a.id) setPicked(left[0]?.id || "other"); }}>
                        <Icon name="x" size={14} />
                      </button>
                    </div>
                  ))}
                  <div className={`lx-account ${picked === "other" ? "on" : ""}`}>
                    <label className="lx-account-pick">
                      <input type="radio" name="account" checked={picked === "other"} onChange={() => setPicked("other")} />
                      <span className="avatar sm lx-plus" aria-hidden="true">+</span>
                      <span className="lx-account-name"><strong>Another account</strong></span>
                    </label>
                  </div>
                </div>
              )}
              {account && !account.passkeys.length && <p className="lx-note">{account.display_name} has no passkey yet: sign in with the password, then add one in My account → Security.</p>}
              <button type="button" className="btn primary lx-wide" disabled={!canPasskey || (!!account && !account.passkeys.length)}
                onClick={() => passkey("passwordless", account?.passkeys)}>
                <Icon name="key" /> Continue with Passkey
              </button>
              {!canPasskey && <p className="lx-note">Passkeys need the secure HTTPS address of this app.</p>}
              {hasOthers && <><div className="auth-or" aria-hidden="true"><span>or</span></div>{others}</>}
              <p className="lx-note">No password needed. Your passkey never leaves your device.</p>
            </div>
          ) : (
            <form onSubmit={submit} noValidate className="lx-panel" role={showTabs ? "tabpanel" : undefined} id="panel-password" aria-labelledby={showTabs ? "tab-password" : undefined} key="password">
              <div className="lx-field">
                <label htmlFor="username" className="sr-only">Email or username</label>
                <input id="username" type="text" placeholder="Email or username" autoComplete={passwordless && canPasskey ? "username webauthn" : "username"} autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} required />
              </div>
              <div className="lx-field">
                <label htmlFor="password" className="sr-only">Password</label>
                <input id="password" type={show ? "text" : "password"} placeholder="Password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
                <button type="button" className="icon-btn lx-eye" aria-label={show ? "Hide password" : "Show password"} onClick={() => setShow(!show)}><Icon name="eye" /></button>
              </div>
              <div className="lx-row">
                <label className="check"><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember me</label>
                <Link to="/forgot-password">Forgot password?</Link>
              </div>
              <button className="btn primary lx-wide" disabled={busy || !username || !password}>Sign in <Icon name="arrow" /></button>
              {hasOthers && <><div className="auth-or" aria-hidden="true"><span>or</span></div>{others}</>}
              <p className="lx-note">Two-step verification follows if it is set up.</p>
            </form>
          )}
        </AuthCard>
      ) : (
        <AuthCard title="Verification" onBack={() => { setStep("password"); setCode(""); setError(""); }} backLabel="Start over">
          <p className="lx-center">{useRecovery ? "Enter one of your recovery codes." : methods.includes("totp") ? "Enter the 6-digit code from your authenticator app or password manager." : "Confirm with your passkey."}</p>
          {error && <div className="alert error" role="alert">{error}</div>}
          <form onSubmit={submit} noValidate className="lx-panel">
            {methods.includes("passkey") && !useRecovery && (
              <button type="button" className="btn primary lx-wide" disabled={!canPasskey} onClick={() => passkey("2fa")}><Icon name="key" /> Use a passkey</button>
            )}
            {methods.includes("passkey") && !canPasskey && <p className="lx-note">Passkeys need the secure HTTPS address of this app.</p>}
            {(methods.includes("totp") || useRecovery) && (
              <>
                <div className="lx-field">
                  <label htmlFor="code" className="sr-only">{useRecovery ? "Recovery code" : "Authentication code"}</label>
                  <input id="code" name={useRecovery ? "recovery-code" : "one-time-code"} type="text" inputMode={useRecovery ? "text" : "numeric"} placeholder={useRecovery ? "Recovery code" : "Authentication code"}
                    autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} autoFocus={!methods.includes("passkey")} />
                </div>
                <button className="btn primary lx-wide" disabled={busy || !code}>Verify</button>
              </>
            )}
            {(methods.includes("recovery") || methods.includes("totp")) && <button type="button" className="btn ghost small" onClick={() => { setUseRecovery(!useRecovery); setCode(""); }}>{useRecovery ? (methods.includes("totp") ? "Use authenticator code" : "Use a passkey") : "Use a recovery code"}</button>}
          </form>
        </AuthCard>
      )}
    </AuthFrame>
  );
}

export function ForgotPassword() {
  const nav = useNavigate();
  const [ident, setIdent] = useState("");
  const [msg, setMsg] = useState("");
  return (
    <AuthFrame>
      <AuthCard title="Reset password" onBack={() => nav("/login")} backLabel="Back to sign in">
      <form className="lx-panel" onSubmit={async (e) => { e.preventDefault(); const r = await api<{ message: string }>("auth/password/forgot", { body: { username: ident } }).catch((x) => ({ message: x.message })); setMsg(r.message); }}>
        <p className="lx-center">Enter your username or registered email address.</p>
        {msg && <div className="alert ok" role="status">{msg}</div>}
        <div className="lx-field"><label htmlFor="ident" className="sr-only">Username or email</label><input id="ident" type="text" placeholder="Username or email" value={ident} onChange={(e) => setIdent(e.target.value)} /></div>
        <button className="btn primary lx-wide" disabled={!ident}>Send reset link</button>
        <p className="lx-note">No email on your account? Your family administrator can set a temporary password for you.</p>
        <p className="lx-note"><Link to="/login">Back to sign in</Link></p>
      </form>
      </AuthCard>
    </AuthFrame>
  );
}

export function ResetPassword() {
  const [params] = useSearchParams();
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  return (
    <AuthFrame>
      <AuthCard title="Choose a new password">
      <form className="lx-panel" onSubmit={async (e) => {
        e.preventDefault();
        if (pw !== pw2) return setError("The passwords do not match.");
        try { await api("auth/password/reset", { body: { token: params.get("token"), password: pw } }); setDone(true); } catch (x: any) { setError(x.message); }
      }}>
        {error && <div className="alert error" role="alert">{error}</div>}
        {done ? <div className="alert ok">Password changed. <Link to="/login">Sign in</Link></div> : (
          <>
            <div className="field"><label htmlFor="pw">New password</label><input id="pw" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /><div className="hint">At least 10 characters; avoid common passwords.</div></div>
            <div className="field"><label htmlFor="pw2">Repeat password</label><input id="pw2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>
            <button className="btn primary lx-wide" disabled={!pw}>Save password</button>
          </>
        )}
      </form>
      </AuthCard>
    </AuthFrame>
  );
}

export function ChangePassword({ forced }: { forced?: boolean }) {
  const { refresh } = useSession();
  const [cur, setCur] = useState("");
  const [pw, setPw] = useState("");
  const [pw2, setPw2] = useState("");
  const [error, setError] = useState("");
  const [ok, setOk] = useState(false);
  const body = (
    <form onSubmit={async (e) => {
      e.preventDefault();
      setError("");
      if (pw !== pw2) return setError("The new passwords do not match.");
      try { await api("auth/password/change", { body: { current_password: cur, new_password: pw } }); setOk(true); setCur(""); setPw(""); setPw2(""); await refresh(); } catch (x: any) { setError(x.message); }
    }}>
      {forced && <p className="lx-center">Your administrator gave you a temporary password. Choose a new one to continue.</p>}
      {error && <div className="alert error" role="alert">{error}</div>}
      {ok && <div className="alert ok" role="status">Password changed. Other devices were signed out.</div>}
      <div className="field"><label htmlFor="cur">Current password</label><input id="cur" type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} /></div>
      <div className="field"><label htmlFor="npw">New password</label><input id="npw" type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /><div className="hint">At least 10 characters; not similar to your username.</div></div>
      <div className="field"><label htmlFor="npw2">Repeat new password</label><input id="npw2" type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></div>
      <button className="btn primary" disabled={!cur || !pw}>Change password</button>
    </form>
  );
  return forced ? <AuthFrame><AuthCard title="Set your own password">{body}</AuthCard></AuthFrame> : body;
}


/** Shown when the administrator requires two-step verification and this account has none yet. */
export function ForcedTwoFactor() {
  const { session, refresh } = useSession();
  const [setup, setSetup] = useState<{ secret: string; qr_svg: string } | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [err, setErr] = useState("");
  const [reauth, setReauth] = useState<(() => void) | null>(null);
  const startTotp = async () => {
    setErr("");
    try { setSetup(await api("me/totp/setup", { method: "POST" })); }
    catch (e: any) { if (e.data?.code === "reauth_required") setReauth(() => async () => { setReauth(null); startTotp(); }); else setErr(e.message); }
  };
  return (
    <AuthFrame>
      <div className="stack">
        <h1>Set up two-step verification</h1>
        <p className="muted">Your family administrator requires a second step at sign-in. Choose a passkey (fingerprint, face or PIN on your device) or an authenticator app. Your password stays the same.</p>
        {err && <div className="alert error" role="alert">{err}</div>}
        {codes ? (
          <div className="alert warn"><strong>Recovery codes — shown once.</strong> Store them safely; each works one time.<pre className="mono">{codes.join("\n")}</pre>
            <button className="btn primary" onClick={() => refresh()}>Continue</button></div>
        ) : (
          <>
            <PasskeysCard />
            {session?.totp_allowed !== false && (
              <div className="card">
                <h2>Authenticator app</h2>
                {!setup ? <button className="btn" onClick={startTotp}>Set up an authenticator app</button> : (
                  <form className="stack" onSubmit={async (e) => { e.preventDefault(); try { const r = await api("me/totp/enable", { body: { code: code.replace(/[\s-]/g, "") } }); setCodes(r.recovery_codes); } catch (x: any) { setErr(x.message); } }}>
                    <div style={{ width: 200, background: "#fff" }} dangerouslySetInnerHTML={{ __html: setup.qr_svg.replace(/<\?xml[^>]*>/, "") }} />
                    <code>{setup.secret}</code>
                    <label htmlFor="ft-code">Code from the app</label>
                    <input id="ft-code" name="one-time-code" type="text" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} style={{ maxWidth: 180 }} />
                    <button className="btn primary" disabled={!code}>Verify & enable</button>
                  </form>
                )}
              </div>
            )}
            <button className="btn primary" onClick={() => refresh()}>I have set it up — continue</button>
          </>
        )}
        <button className="btn ghost" onClick={() => api("auth/logout", { method: "POST" }).then(() => refresh())}>Sign out</button>
      </div>
      {reauth && <Reauth onClose={() => setReauth(null)} onDone={reauth} />}
    </AuthFrame>
  );
}
