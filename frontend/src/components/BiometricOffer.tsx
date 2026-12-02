import { useEffect, useState } from "react";
import { api } from "../api";
import { useSession } from "../session";
import { biometricLabel, createPasskey, passkeyErrorMessage, platformAuthenticatorAvailable, runningInstalled } from "../webauthn";
import { Reauth, withReauth } from "./Reauth";
import { Icon, useToast } from "./ui";

const KEY = (uid: string | number) => `pd-biometric-offer:${uid}`;

/** One-time offer in the installed app (and on phones) to create a passkey on this device, so the next sign-in,
 * "Confirm it's you", protected folders and the app lock use Face ID / fingerprint instead of the password. */
export default function BiometricOffer() {
  const { session, refresh } = useSession();
  const toast = useToast();
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reauth, setReauth] = useState<(() => void) | null>(null);
  const user = session?.user;
  useEffect(() => {
    if (!user || session?.passkeys_enabled === false) return;
    let seen = false;
    try { seen = !!localStorage.getItem(KEY(user.id)); } catch { /* private mode: offer again next time */ }
    if (seen || (user.passkey_count || 0) > 0) return;
    if (!runningInstalled() && !/iPhone|iPad|Android/.test(navigator.userAgent)) return;
    platformAuthenticatorAvailable().then(setShow);
  }, [user?.id, user?.passkey_count]);
  if (!show || !user) return null;
  const label = biometricLabel();
  const dismiss = () => { try { localStorage.setItem(KEY(user.id), new Date().toISOString()); } catch { /* ignore */ } setShow(false); };
  const setUp = withReauth(async () => {
    setBusy(true);
    try {
      const options = await api("me/passkeys", { body: { step: "options" } });
      let credential;
      try { credential = await createPasskey(options); } catch (e: any) { throw new Error(passkeyErrorMessage(e)); }
      await api("me/passkeys", { body: { credential, name: runningInstalled() ? `${label} (installed app)` : label } });
      toast(`${label[0].toUpperCase()}${label.slice(1)} is set up on this device`);
      dismiss();
      refresh();
    } finally { setBusy(false); }
  }, setReauth, toast);
  return (
    <div className="alert" role="region" aria-label="Faster sign-in" data-biometric-offer>
      <div className="row between" style={{ flexWrap: "wrap", gap: ".6rem" }}>
        <div className="grow"><strong><Icon name="shield" size={16} /> Unlock with {label} next time?</strong>
          <div className="small">Create a passkey on this device: signing in, confirming it's you and opening protected folders then use {label} instead of your password.</div></div>
        <div className="row" style={{ gap: ".4rem" }}>
          <button className="btn small" onClick={dismiss}>Not now</button>
          <button className="btn small primary" disabled={busy} onClick={setUp}>Set up {label}</button>
        </div>
      </div>
      {reauth && <Reauth onClose={() => setReauth(null)} onDone={reauth} />}
    </div>
  );
}
