import { describe, expect, it } from "vitest";
import { ADMIN_GROUPS, canOpen, groupOf, hasAdminMenu, isAdminPath, rolesOf, tabHref, visibleGroups } from "./adminMenu";

const main = { admin: true, secAdmin: false, delegate: false };
const sec = { admin: false, secAdmin: true, delegate: false };
const del = { admin: false, secAdmin: false, delegate: true };
const member = { admin: false, secAdmin: false, delegate: false };

describe("menu redesign: Admin Settings groups", () => {
  it("covers every former Settings section exactly once (no page lost in the regrouping)", () => {
    const sections = ADMIN_GROUPS.flatMap((g) => g.tabs.map((t) => t.section));
    const former = ["general", "family", "documents", "processing", "notifications", "connections", "authentication", "backup",
      "security", "activity", "performance", "system", "ai", "offline", "overview"];
    expect(new Set(sections)).toEqual(new Set(former));
    expect(ADMIN_GROUPS).toHaveLength(9);
  });

  it("main administrator sees all nine groups with their sub-tabs", () => {
    const g = visibleGroups(main);
    expect(g.map((x) => x.label)).toEqual(["General", "Family & Users", "Security & Access", "Documents & OCR", "Activity & Health",
      "Notifications", "Backup & Recovery", "Offline & PWA", "System"]);
    expect(g.find((x) => x.id === "security")!.tabs.map((t) => t.label)).toEqual(["Security", "Authentication", "Connections"]);
    expect(g.find((x) => x.id === "activity")!.tabs.map(tabHref)).toEqual(["/settings/activity", "/settings/activity?view=logins",
      "/settings/activity?view=map", "/settings/activity?view=traffic", "/settings/performance"]);
  });

  it("Administrator role sees only security and operations, family labelled Users", () => {
    const g = visibleGroups(sec);
    expect(g.map((x) => x.label)).toEqual(["Users", "Security & Access", "Activity & Health", "System"]);
    expect(g.find((x) => x.id === "security")!.tabs.map((t) => t.section)).toEqual(["security"]);
    expect(g.find((x) => x.id === "activity")!.tabs.map((t) => t.section)).toEqual(["performance"]);
    expect(canOpen("authentication", sec)).toBe(false);
    expect(canOpen("backup", sec)).toBe(false);
  });

  it("delegated family manager sees Family & Users only; a family member has no admin menu", () => {
    expect(visibleGroups(del).map((x) => x.label)).toEqual(["Family & Users"]);
    expect(hasAdminMenu(del)).toBe(true);
    expect(hasAdminMenu(member)).toBe(false);
    expect(visibleGroups(member)).toEqual([]);
    expect(canOpen("account", member)).toBe(true);
    expect(canOpen("family", member)).toBe(false);
  });

  it("knows which pages belong to Admin Settings", () => {
    expect(isAdminPath("/settings/authentication")).toBe(true);
    expect(isAdminPath("/settings/activity")).toBe(true);
    expect(isAdminPath("/settings/account")).toBe(false);
    expect(isAdminPath("/settings")).toBe(false);
    expect(isAdminPath("/settings/unknown")).toBe(false);
    expect(isAdminPath("/folders")).toBe(false);
    expect(groupOf("connections")!.id).toBe("security");
    expect(groupOf("ai")!.id).toBe("documents");
  });

  it("reads roles from the session", () => {
    expect(rolesOf(null)).toEqual(member);
    expect(rolesOf({ user: { is_main_admin: true, is_admin: true } } as any)).toEqual(main);
    expect(rolesOf({ user: { is_main_admin: false, is_admin: true } } as any)).toEqual(sec);
    expect(rolesOf({ user: { is_main_admin: false, is_admin: false }, delegations: [{ group: "g", group_id: "1", scopes: [] }] } as any)).toEqual(del);
  });
});
