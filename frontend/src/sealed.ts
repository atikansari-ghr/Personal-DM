// Protected folders offline (Change Set AC): copies of documents from protected folders are kept on this device
// only in sealed form, and opening them needs Face ID / fingerprint / device PIN — also without a connection.
//
// How: when the person sets it up, the device asks one of their passkeys for its WebAuthn PRF secret (computed inside
// the authenticator after user verification, never sent to the server). A key derived from it (HKDF) encrypts the
// private half of an RSA-OAEP key pair made on this device. Each copy is encrypted with its own random AES-GCM key,
// wrapped with the public half, so syncing new copies needs no Face ID; reading one needs the private half, i.e.
// the passkey's PRF secret again. Metadata (title, file name, folder path, type) is sealed the same way.
// Nothing here is a secret by itself: without the passkey (and the person's face/finger/PIN) the copies stay closed.

import { api } from "./api";
import { rememberPasskey } from "./webauthn";

export class NoPrfError extends Error {
  constructor() { super("This device or passkey cannot unlock protected folders without a connection (it needs WebAuthn PRF: iOS/iPadOS 18 or later, Android with Google Password Manager, or a recent Chrome, Edge or Safari)."); }
}

interface SealRecord { v: 1; deviceId: string; credentialId: string; rpId: string; salt: string; publicKey: string; privIv: string; privCt: string }
export interface Sealed { wk: string; iv: string; miv: string; meta: string }
export interface SealedMeta { title: string; name: string; mime: string; path: string; folder: string }

const enc = new TextEncoder();
const dec = new TextDecoder();
const KEY = (uid: string) => `pd-offline-seal:${uid}`;
const b64 = (buf: ArrayBuffer | Uint8Array): string => { let s = ""; new Uint8Array(buf as ArrayBuffer).forEach((b) => (s += String.fromCharCode(b))); return btoa(s); };
const unb64 = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const b64u = (buf: ArrayBuffer | null) => (buf ? b64(buf).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : null);
const unb64u = (s: string) => unb64(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
const rand = (n: number) => crypto.getRandomValues(new Uint8Array(n));

function record(uid: string): SealRecord | null {
  try { const r = JSON.parse(localStorage.getItem(KEY(uid)) || "null"); return r?.v === 1 ? r : null; } catch { return null; }
}
export const sealingReady = (uid: string) => !!record(uid);
export function forgetSealing(uid: string) { try { localStorage.removeItem(KEY(uid)); } catch { /* ignore */ } unlocked.delete(uid); }

// ------------------------------------------------------------------ unlocked state (memory only, a few minutes)
const unlocked = new Map<string, { key: CryptoKey; until: number }>();
let listenersSet = false;
export function sealedUnlocked(uid: string): boolean {
  const u = unlocked.get(uid);
  if (u && u.until > Date.now()) return true;
  unlocked.delete(uid);
  return false;
}
export function lockSealed() { unlocked.clear(); window.dispatchEvent(new Event("pd:sealed-locked")); }
function remember(uid: string, key: CryptoKey, minutes = 5) {
  unlocked.set(uid, { key, until: Date.now() + minutes * 60_000 });
  if (!listenersSet) { // closed again when the app goes to the background, like protected folders online
    listenersSet = true;
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") lockSealed(); });
  }
}

async function kek(prf: ArrayBuffer, deviceId: string, salt: Uint8Array): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", prf, "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: salt as BufferSource, info: enc.encode(`pd-offline-protected-v1:${deviceId}`) },
    base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

async function prfAssertion(publicKey: PublicKeyCredentialRequestOptions, salt: Uint8Array) {
  const cred = (await navigator.credentials.get({ publicKey: { ...publicKey, extensions: { prf: { eval: { first: salt } } } as any } })) as PublicKeyCredential;
  const ext: any = cred.getClientExtensionResults();
  const prf: ArrayBuffer | undefined = ext?.prf?.results?.first;
  return { cred, prf };
}

/** Set this device up: one Face ID / fingerprint prompt, verified by the server like a folder unlock. */
export async function setUpSealing(uid: string, deviceId: string): Promise<void> {
  if (!window.PublicKeyCredential || !crypto?.subtle) throw new NoPrfError();
  const options = await api<any>(`offline/devices/${deviceId}/protected`, { body: { step: "options" } });
  const salt = rand(32);
  const { cred, prf } = await prfAssertion({
    ...options, challenge: unb64u(options.challenge) as BufferSource,
    allowCredentials: (options.allowCredentials || []).map((c: any) => ({ ...c, id: unb64u(c.id) })),
  }, salt);
  if (!prf) throw new NoPrfError();
  rememberPasskey(cred.id);
  const r = cred.response as AuthenticatorAssertionResponse;
  const ext: any = { ...cred.getClientExtensionResults() };
  delete ext.prf; // the PRF secret never leaves the device
  await api(`offline/devices/${deviceId}/protected`, { body: { credential: {
    id: cred.id, rawId: b64u(cred.rawId), type: cred.type, clientExtensionResults: ext,
    response: { clientDataJSON: b64u(r.clientDataJSON), authenticatorData: b64u(r.authenticatorData), signature: b64u(r.signature), userHandle: b64u(r.userHandle) },
  } } });
  const wrapKey = await kek(prf, deviceId, salt);
  const pair = (await crypto.subtle.generateKey({ name: "RSA-OAEP", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true, ["wrapKey", "unwrapKey"])) as CryptoKeyPair;
  const spki = await crypto.subtle.exportKey("spki", pair.publicKey);
  const pkcs8 = await crypto.subtle.exportKey("pkcs8", pair.privateKey);
  const privIv = rand(12);
  const privCt = await crypto.subtle.encrypt({ name: "AES-GCM", iv: privIv }, wrapKey, pkcs8);
  const rec: SealRecord = { v: 1, deviceId, credentialId: cred.id, rpId: options.rpId || location.hostname, salt: b64(salt), publicKey: b64(spki), privIv: b64(privIv), privCt: b64(privCt) };
  localStorage.setItem(KEY(uid), JSON.stringify(rec));
  remember(uid, pair.privateKey);
}

/** Open sealed copies for a few minutes: Face ID / fingerprint / PIN on this device, no connection needed. */
export async function unlockSealed(uid: string, minutes = 5): Promise<void> {
  const rec = record(uid);
  if (!rec) throw new Error("Protected folders are not set up for offline use on this device.");
  const salt = unb64(rec.salt);
  const { prf } = await prfAssertion({
    challenge: rand(32) as BufferSource, rpId: rec.rpId, timeout: 60_000, userVerification: "required",
    allowCredentials: [{ type: "public-key", id: unb64u(rec.credentialId) as BufferSource }],
  }, salt);
  if (!prf) throw new NoPrfError();
  try {
    const pkcs8 = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(rec.privIv) as BufferSource }, await kek(prf, rec.deviceId, salt), unb64(rec.privCt) as BufferSource);
    const key = await crypto.subtle.importKey("pkcs8", pkcs8, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["unwrapKey"]);
    remember(uid, key, minutes);
    window.dispatchEvent(new Event("pd:sealed-unlocked"));
  } catch {
    throw new Error("This passkey cannot open the protected copies on this device. Set protected folders offline up again.");
  }
}

/** Seal one downloaded copy (needs only the public key: syncing works without Face ID). */
export async function seal(uid: string, data: ArrayBuffer, meta: SealedMeta): Promise<{ blob: ArrayBuffer; sealed: Sealed }> {
  const rec = record(uid);
  if (!rec) throw new Error("Set up protected folders offline on this device first.");
  const pub = await crypto.subtle.importKey("spki", unb64(rec.publicKey) as BufferSource, { name: "RSA-OAEP", hash: "SHA-256" }, false, ["wrapKey"]);
  const k = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  const iv = rand(12), miv = rand(12);
  const blob = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, data);
  const metaCt = await crypto.subtle.encrypt({ name: "AES-GCM", iv: miv }, k, enc.encode(JSON.stringify(meta)));
  const wk = await crypto.subtle.wrapKey("raw", k, pub, { name: "RSA-OAEP" });
  return { blob, sealed: { wk: b64(wk), iv: b64(iv), miv: b64(miv), meta: b64(metaCt) } };
}

async function itemKey(uid: string, s: Sealed): Promise<CryptoKey> {
  const u = unlocked.get(uid);
  if (!u || u.until <= Date.now()) throw new Error("Unlock protected copies first.");
  return crypto.subtle.unwrapKey("raw", unb64(s.wk) as BufferSource, u.key, { name: "RSA-OAEP" }, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
}

export async function openSealedMeta(uid: string, s: Sealed): Promise<SealedMeta> {
  const k = await itemKey(uid, s);
  return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(s.miv) as BufferSource }, k, unb64(s.meta) as BufferSource)));
}

export async function openSealedData(uid: string, s: Sealed, data: ArrayBuffer): Promise<ArrayBuffer> {
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(s.iv) as BufferSource }, await itemKey(uid, s), data);
}
