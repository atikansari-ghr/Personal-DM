// Browser side of passkeys (WebAuthn). Converts the server's JSON options to the binary form the browser API
// expects and the resulting credential back to JSON. Works with platform authenticators (phone, Windows Hello,
// macOS/iOS), password managers and security keys; nothing vendor-specific.

const toBuf = (s: string): ArrayBuffer => {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
};
const toB64u = (buf: ArrayBuffer | null): string | null => {
  if (!buf) return null;
  let s = "";
  new Uint8Array(buf).forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

// The passkey this device used last (its id only). Sent to the server so it asks for that one passkey: iOS and
// Android then go straight to Face ID / fingerprint instead of listing every saved passkey (iCloud Keychain,
// Bitwarden, 1Password …). Not a secret; the server ignores an id that is not one of the account's active passkeys.
const DEVICE_PASSKEY = "pd-passkey-id";
export function devicePasskey(): string {
  try { return localStorage.getItem(DEVICE_PASSKEY) || ""; } catch { return ""; }
}
export function rememberPasskey(id: string | null | undefined) {
  try { if (id) localStorage.setItem(DEVICE_PASSKEY, id); } catch { /* private mode */ }
}

export function passkeysSupported(): boolean {
  return typeof window !== "undefined" && !!window.PublicKeyCredential && window.isSecureContext;
}

export async function createPasskey(options: any): Promise<any> {
  const publicKey: PublicKeyCredentialCreationOptions = {
    ...options,
    challenge: toBuf(options.challenge),
    user: { ...options.user, id: toBuf(options.user.id) },
    excludeCredentials: (options.excludeCredentials || []).map((c: any) => ({ ...c, id: toBuf(c.id) })),
    extensions: { ...(options.extensions || {}), credProps: true } as any,
  };
  const cred = (await navigator.credentials.create({ publicKey })) as PublicKeyCredential;
  rememberPasskey(cred.id); // created on this device: ask for it first from now on
  const r = cred.response as AuthenticatorAttestationResponse;
  return {
    id: cred.id, rawId: toB64u(cred.rawId), type: cred.type,
    response: { clientDataJSON: toB64u(r.clientDataJSON), attestationObject: toB64u(r.attestationObject), transports: r.getTransports?.() || [] },
    clientExtensionResults: cred.getClientExtensionResults(),
  };
}

/** Browser offers passkeys in the username field's autofill list (WebAuthn conditional mediation). */
export async function conditionalMediationAvailable(): Promise<boolean> {
  try {
    const PKC: any = window.PublicKeyCredential;
    return !!PKC?.isConditionalMediationAvailable && (await PKC.isConditionalMediationAvailable());
  } catch {
    return false;
  }
}

export async function getPasskey(options: any, extra: { mediation?: "conditional"; signal?: AbortSignal } = {}): Promise<any> {
  const publicKey: PublicKeyCredentialRequestOptions = {
    ...options,
    challenge: toBuf(options.challenge),
    allowCredentials: (options.allowCredentials || []).map((c: any) => ({ ...c, id: toBuf(c.id) })),
  };
  const cred = (await navigator.credentials.get({ publicKey, ...(extra as any) })) as PublicKeyCredential;
  rememberPasskey(cred.id);
  const r = cred.response as AuthenticatorAssertionResponse;
  return {
    id: cred.id, rawId: toB64u(cred.rawId), type: cred.type,
    response: { clientDataJSON: toB64u(r.clientDataJSON), authenticatorData: toB64u(r.authenticatorData), signature: toB64u(r.signature), userHandle: toB64u(r.userHandle) },
    clientExtensionResults: cred.getClientExtensionResults(),
  };
}

export function passkeyErrorMessage(e: any): string {
  if (e?.name === "NotAllowedError") return "The passkey request was cancelled or timed out.";
  if (e?.name === "InvalidStateError") return "This passkey is already registered.";
  if (e?.name === "SecurityError") return "Passkeys need the secure HTTPS address of this app.";
  if (e?.name === "NotSupportedError") return "This browser cannot use a passkey without an account. Pick your account on the Passkey tab, or sign in with your password.";
  return e?.message || "The passkey could not be used.";
}

/** True when this device has a built-in authenticator that verifies the person (Face ID, Touch ID, fingerprint,
 * face unlock, Windows Hello). */
export async function platformAuthenticatorAvailable(): Promise<boolean> {
  try {
    const PKC: any = window.PublicKeyCredential;
    return passkeysSupported() && !!PKC?.isUserVerifyingPlatformAuthenticatorAvailable && (await PKC.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

/** What the person will see when the device asks for verification: "Face ID", "fingerprint or face unlock" ... */
export function biometricLabel(ua: string = navigator.userAgent): string {
  if (/iPhone|iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "Face ID or Touch ID";
  if (/Android/.test(ua)) return "fingerprint or face unlock";
  if (/Windows/.test(ua)) return "Windows Hello";
  if (/Mac OS X/.test(ua)) return "Touch ID";
  return "fingerprint, face or PIN";
}

/** The installed app (home-screen PWA) rather than a browser tab. */
export function runningInstalled(): boolean {
  try {
    return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as any).standalone === true;
  } catch {
    return false;
  }
}
