// Menu redesign: the sidebar has a Personal | Admin Settings switch. Admin Settings lists the administration sections
// in groups; a group with several sections shows them as highlighted sub-tabs. Section URLs (/settings/<section>)
// are unchanged, so old links and bookmarks still open the right page.
import type { Session } from "./types";

export interface AdminTab { section: string; label: string; view?: string }  // view: ?view= inside the section
export interface AdminGroup { id: string; label: string; icon: string; tabs: AdminTab[] }

export const ADMIN_GROUPS: AdminGroup[] = [
  { id: "general", label: "General", icon: "settings", tabs: [{ section: "general", label: "General" }, { section: "overview", label: "Overview & sign-in" }] },
  { id: "family", label: "Family & Users", icon: "users", tabs: [{ section: "family", label: "Family & access" }] },
  { id: "security", label: "Security & Access", icon: "shield", tabs: [{ section: "security", label: "Security" }, { section: "authentication", label: "Authentication" }, { section: "connections", label: "Connections" }] },
  { id: "documents", label: "Documents & OCR", icon: "file", tabs: [{ section: "documents", label: "Documents & folders" }, { section: "processing", label: "OCR & processing" }, { section: "ai", label: "AI" }] },
  { id: "activity", label: "Activity & Health", icon: "clock", tabs: [
    { section: "activity", label: "Health & audit log" }, { section: "activity", view: "logins", label: "Login audit" },
    { section: "activity", view: "map", label: "Sign-in map & Trusted Zones" }, { section: "activity", view: "traffic", label: "Traffic analytics" },
    { section: "performance", label: "Performance" }] },
  { id: "notifications", label: "Notifications", icon: "bell", tabs: [{ section: "notifications", label: "Notifications" }] },
  { id: "backup", label: "Backup & Recovery", icon: "db", tabs: [{ section: "backup", label: "Backup & Recovery" }] },
  { id: "offline", label: "Offline & PWA", icon: "offline", tabs: [{ section: "offline", label: "Offline & PWA" }] },
  { id: "system", label: "System", icon: "monitor", tabs: [{ section: "system", label: "System" }] },
];

export interface Roles { admin: boolean; secAdmin: boolean; delegate: boolean }

export function rolesOf(session: Session | null | undefined): Roles {
  const admin = !!session?.user?.is_main_admin;
  return { admin, secAdmin: !admin && !!session?.user?.is_admin, delegate: (session?.delegations || []).length > 0 };
}

/** May this person open the section? Same rules the Settings page always used. */
export function canOpen(section: string, r: Roles): boolean {
  if (section === "account") return true;
  if (r.admin) return ADMIN_GROUPS.some((g) => g.tabs.some((t) => t.section === section));
  if (section === "family") return r.secAdmin || r.delegate;
  return r.secAdmin && ["security", "performance", "system"].includes(section);
}

export const hasAdminMenu = (r: Roles) => r.admin || r.secAdmin || r.delegate;

/** The groups and sub-tabs this person sees (labels follow their role). */
export function visibleGroups(r: Roles): AdminGroup[] {
  return ADMIN_GROUPS.map((g) => ({
    ...g,
    label: g.id === "family" && r.secAdmin && !r.delegate ? "Users" : g.label,
    tabs: g.tabs.filter((t) => canOpen(t.section, r)),
  })).filter((g) => g.tabs.length > 0);
}

export const tabHref = (t: AdminTab) => `/settings/${t.section}${t.view ? `?view=${t.view}` : ""}`;

export const groupOf = (section: string, groups: AdminGroup[] = ADMIN_GROUPS) => groups.find((g) => g.tabs.some((t) => t.section === section));

/** Is this location an Admin Settings page? (My account is personal.) */
export function isAdminPath(pathname: string): boolean {
  const m = pathname.match(/^\/settings(?:\/([^/]+))?\/?$/);
  if (!m) return false;
  return !!m[1] && m[1] !== "account" && !!groupOf(m[1]);
}
