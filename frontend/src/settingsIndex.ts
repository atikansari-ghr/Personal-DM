// Context-aware search: inside Settings the header search looks through settings (admin tabs, named cards, My
// account tabs and every setting the person can see) instead of documents. Pure helpers so they can be unit-tested.
import { ADMIN_GROUPS, type AdminGroup, tabHref } from "./adminMenu";

export interface SettingHit { title: string; path: string; desc: string; href: string; words: string }
export interface SettingDefLite { key: string; label: string; description?: string; section: string }

export const ACCOUNT_TABS: [string, string][] = [
  ["profile", "Profile"], ["security", "Password & security"], ["linked", "Linked accounts"], ["appearance", "Appearance"],
  ["signins", "Sign-in security"], ["notifications", "Notifications"], ["calendar", "Calendar"], ["email", "Email imports"],
];

/** Named cards inside admin tabs (section → [title, description, anchor]). */
const CARDS: Record<string, [string, string, string?][]> = {
  overview: [
    ["Holiday corrections", "Confirm or correct public holiday dates"],
    ["Weekend and family calendars", "Weekend days, Work and Family birthdays calendars, reminders", "family-calendars"],
    ["Sign-in designs", "Background and layout of the sign-in page"],
  ],
  family: [["Family members", "Add, edit or disable members, date of birth"], ["Groups and delegations", "Family groups, heads and delegates"]],
  backup: [["Backup destinations", "Where recovery points are stored"], ["Recovery Explorer", "Restore documents from a recovery point"]],
};
const ACCOUNT_CARDS: [string, string, string, string?][] = [
  ["calendar", "Date of birth and weekend", "Your birthday and your own weekend days", "mine"],
  ["calendar", "My calendars", "Show or hide family calendars, your own reminders"],
  ["notifications", "Notification channels", "Email, push and in-app delivery"],
];

/** Where a registry section's settings are shown. */
const SECTION_TAB: Record<string, string> = {
  storage: "backup", login: "overview", antivirus: "security", security_center: "security", identity: "authentication",
  maintenance: "system", sessions: "security",
};
const ACCOUNT_SECTION: Record<string, string> = { appearance: "appearance", my_security: "security", my_notifications: "notifications" };

export function buildIndex(groups: AdminGroup[], settings: SettingDefLite[] = []): SettingHit[] {
  const out: SettingHit[] = [];
  const add = (title: string, path: string, desc: string, href: string) => out.push({ title, path, desc, href, words: `${title} ${path} ${desc}`.toLowerCase() });
  const tabOf = (section: string) => {
    for (const g of groups) for (const t of g.tabs) if (t.section === section && !t.view) return { g, t };
    return null;
  };
  for (const g of groups) {
    for (const t of g.tabs) {
      add(t.label, g.tabs.length > 1 ? `Admin Settings › ${g.label}` : "Admin Settings", g.tabs.length > 1 ? `${g.label} tab` : "Section", tabHref(t));
      if (!t.view) for (const [title, desc, anchor] of CARDS[t.section] || []) add(title, `${g.label} › ${t.label}`, desc, `${tabHref(t)}${anchor ? `#${anchor}` : ""}`);
    }
  }
  for (const [k, l] of ACCOUNT_TABS) add(l, "My account", "Personal settings", `/settings/account?tab=${k}`);
  for (const [tab, title, desc, anchor] of ACCOUNT_CARDS) add(title, `My account › ${ACCOUNT_TABS.find(([k]) => k === tab)?.[1]}`, desc, `/settings/account?tab=${tab}${anchor ? `#${anchor}` : ""}`);
  for (const s of settings) {
    if (s.section.endsWith("_hidden")) continue;
    const acc = ACCOUNT_SECTION[s.section];
    if (acc) { add(s.label, `My account › ${ACCOUNT_TABS.find(([k]) => k === acc)?.[1]}`, s.description || "", `/settings/account?tab=${acc}`); continue; }
    const hit = tabOf(SECTION_TAB[s.section] || s.section);
    if (hit) add(s.label, `${hit.g.label} › ${hit.t.label}`, s.description || "", tabHref(hit.t));
  }
  return out;
}

/** Every word must match; titles that start with the query rank first. */
export function searchIndex(index: SettingHit[], q: string, limit = 8): SettingHit[] {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const ql = q.trim().toLowerCase();
  const seen = new Set<string>();
  return index
    .filter((h) => words.every((w) => h.words.includes(w)))
    .map((h) => ({ h, s: (h.title.toLowerCase().startsWith(ql) ? 0 : h.title.toLowerCase().includes(ql) ? 1 : words.every((w) => h.title.toLowerCase().includes(w)) ? 2 : 3) }))
    .sort((a, b) => a.s - b.s || a.h.title.length - b.h.title.length)
    .map((x) => x.h)
    .filter((h) => { const k = `${h.title}|${h.href}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, limit);
}

export const isSettingsPath = (pathname: string) => /^\/settings(\/|$)/.test(pathname);
export { ADMIN_GROUPS };
