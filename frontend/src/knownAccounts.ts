// Accounts this browser remembers for the sign-in page (Change Set AD): shown on the Passkey tab so a person picks
// themselves and only their own passkeys are requested (iOS / Android then go straight to Face ID / fingerprint).
// Saved only when the person signs in with "Remember me" ticked; signing in without it forgets the account here.
// Stored: id, name, username, initials, colour and passkey ids. No password, token or other secret.
import type { User } from "./types";

export interface KnownAccount { id: string; username: string; display_name: string; initials: string; avatar_color?: string; passkeys: string[]; at: string }

const KEY = "pd-known-accounts";
const MAX = 6;

export function knownAccounts(): KnownAccount[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(list) ? list.filter((a) => a && a.id && a.username) : [];
  } catch {
    return [];
  }
}

function save(list: KnownAccount[]) {
  try { localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX))); } catch { /* private mode */ }
}

/** After a successful sign-in: remember (or refresh) the account, or forget it when "Remember me" was off. */
export function rememberAccount(user: User | null | undefined, remember: boolean, devicePasskey = "") {
  if (!user?.id || !user.username) return;
  const rest = knownAccounts().filter((a) => a.id !== user.id);
  if (!remember) return save(rest);
  const ids = (user.passkey_ids || []) as string[];
  const passkeys = devicePasskey && ids.includes(devicePasskey) ? [devicePasskey, ...ids.filter((i) => i !== devicePasskey)] : ids;
  save([{ id: user.id, username: user.username, display_name: user.display_name, initials: user.initials,
    avatar_color: (user as any).avatar_color, passkeys, at: new Date().toISOString() }, ...rest]);
}

export function forgetAccount(id: string) {
  save(knownAccounts().filter((a) => a.id !== id));
}

/** Keep a remembered account current (name, passkeys added or removed later) whenever its session loads. Accounts
 * that are not remembered stay unremembered. */
export function refreshKnownAccount(user: User | null | undefined, devicePasskey = "") {
  if (user?.id && knownAccounts().some((a) => a.id === user.id)) rememberAccount(user, true, devicePasskey);
}
