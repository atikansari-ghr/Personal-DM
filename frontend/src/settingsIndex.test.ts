import { describe, expect, it } from "vitest";
import { ADMIN_GROUPS, visibleGroups } from "./adminMenu";
import { buildIndex, isSettingsPath, searchIndex } from "./settingsIndex";
import { dayColors } from "./components/Calendars";

const defs = [
  { key: "overview.weather_enabled", label: "Weather widget", description: "Show the weather on the Overview", section: "overview" },
  { key: "me.theme", label: "Theme", description: "Colour theme", section: "appearance" },
  { key: "overview.weekend_days", label: "Weekend days", description: "hidden", section: "overview_hidden" },
  { key: "storage.path", label: "Backup folder", description: "Where backups go", section: "storage" },
];

describe("settings search", () => {
  const ix = buildIndex(ADMIN_GROUPS, defs);
  it("finds named cards with their group › tab path and anchor", () => {
    const [h] = searchIndex(ix, "family calendars");
    expect(h.title).toBe("Weekend and family calendars");
    expect(h.path).toBe("General › Overview & sign-in");
    expect(h.href).toBe("/settings/overview#family-calendars");
  });
  it("maps settings to the tab that shows them and skips hidden sections", () => {
    expect(searchIndex(ix, "weather")[0].href).toBe("/settings/overview");
    expect(searchIndex(ix, "backup folder")[0].href).toBe("/settings/backup");
    expect(searchIndex(ix, "theme")[0].href).toBe("/settings/account?tab=appearance");
    expect(ix.some((h) => h.title === "Weekend days")).toBe(false);
  });
  it("ranks titles that start with the query first and needs every word", () => {
    expect(searchIndex(ix, "calendar")[0].title).toBe("Calendar");
    expect(searchIndex(ix, "zzz nothing")).toEqual([]);
  });
  it("only lists admin tabs the person may open", () => {
    const fam = buildIndex(visibleGroups({ admin: false, secAdmin: false, delegate: false }), []);
    expect(fam.some((h) => h.href.startsWith("/settings/overview"))).toBe(false);
    expect(fam.some((h) => h.href === "/settings/account?tab=calendar")).toBe(true);
  });
  it("knows settings paths", () => {
    expect(isSettingsPath("/settings/overview")).toBe(true);
    expect(isSettingsPath("/settings")).toBe(true);
    expect(isSettingsPath("/search")).toBe(false);
  });
});

describe("calendar day colours", () => {
  const legend = new Map([["hol:SA", "green"], ["cal:1", "rose"], ["weekend", "yellow"]]);
  const d = { date: "2026-12-18", day: 18, holidays: [], cats: ["hol:SA", "cal:1", "weekend"], fill: "green", bars: ["rose", "yellow"] };
  it("uses the server colours when nothing is switched off", () => {
    expect(dayColors(d, legend)).toEqual({ fill: "green", bars: ["rose", "yellow"] });
  });
  it("recomputes fill and bars without the hidden keys", () => {
    expect(dayColors(d, legend, new Set(["hol:SA"]))).toEqual({ fill: "rose", bars: ["yellow"] });
    expect(dayColors(d, legend, new Set(["hol:SA", "cal:1", "weekend"]))).toEqual({ fill: "", bars: [] });
  });
});
