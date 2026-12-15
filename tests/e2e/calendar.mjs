// Calendar and context-aware settings search in a real browser: coloured days (holidays, weekend, family and
// personal calendars), the Year view, birthdays and reminders under today's date, the admin card, My account →
// Calendar, and the Settings | Documents search. Runs on the shared throw-away instance; synthetic data only.
//
// Usage: BASE=http://localhost:8000 node tests/e2e/calendar.mjs
import { chromium } from "playwright";
import fs from "node:fs";
import { cleanShot } from "./shotguard.mjs";

const BASE = process.env.BASE || "http://localhost:8000";
const PW = "Sample-Passw0rd!";
const OUT = "tests/e2e/out/calendar";
const SHOTS = process.env.PUBLIC_SHOTS || "docs/images/screenshots";
fs.mkdirSync(OUT, { recursive: true });
const results = [];
let failed = 0;
const step = async (name, fn) => {
  try { await fn(); results.push(["PASS", name]); console.log("PASS", name); }
  catch (e) { failed++; results.push(["FAIL", name, String(e).slice(0, 800)]); console.log("FAIL", name, String(e).slice(0, 800)); }
};
const expect = (cond, msg) => { if (!cond) throw new Error(msg); };
const api = (page, url, opts = {}) => page.evaluate(async ([url, opts]) => {
  const csrf = decodeURIComponent((document.cookie.match(/pd_csrftoken=([^;]+)/) || [])[1] || "");
  const r = await fetch(url, { method: opts.method || (opts.body ? "POST" : "GET"), headers: { "Content-Type": "application/json", "X-CSRFToken": csrf }, body: opts.body ? JSON.stringify(opts.body) : undefined });
  return { status: r.status, data: r.headers.get("content-type")?.includes("json") ? await r.json() : null };
}, [url, opts]);
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => { errors.push(e.message); console.log("pageerror", e.message); });

await page.goto(BASE + "/login");
await page.fill("#username", "admin");
await page.fill("#password", PW);
await page.click("button:has-text('Sign in')");
await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000 });

const today = new Date((await api(page, "/api/calendar/upcoming")).data.today + "T00:00:00");
const plus = (n) => { const d = new Date(today); d.setDate(d.getDate() + n); return d; };
const members = (await api(page, "/api/family/members")).data.members;
const other = members.find((m) => !m.is_main_admin);
const created = [];
let savedLayout = null;

await step("CAL-1 the main administrator sets a member's date of birth and creates a family calendar with a range entry", async () => {
  expect(other, "a second family member exists");
  const dob = plus(5); dob.setFullYear(dob.getFullYear() - 30);
  let r = await api(page, `/api/family/members/${other.id}`, { method: "PATCH", body: { birth_date: iso(dob) } });
  expect(r.status === 200 && r.data.birth_date === iso(dob), `dob: ${JSON.stringify(r)}`);
  r = await api(page, "/api/calendar/calendars", { body: { family: true, name: "Work days off (sample)", color: "violet", remind: [1] } });
  expect(r.status === 201, `calendar: ${JSON.stringify(r)}`);
  created.push(r.data.id);
  r = await api(page, "/api/calendar/entries", { body: { calendar: r.data.id, title: "Office closed (sample)", start: iso(plus(2)), end: iso(plus(3)) } });
  expect(r.status === 201, `entry: ${JSON.stringify(r)}`);
});

await step("CAL-2 Overview: Today lists birthdays and reminders, and tiles in a row have the same height", async () => {
  // the Today tile shows the list in its rectangular styles (a circle shows the date only)
  const lay = (await api(page, "/api/dashboard/layout")).data;
  savedLayout = lay;
  const layout = { ...lay.layout, date: { ...(lay.layout.date || {}), style: "rect", cols: 5, w: undefined }, summary: { ...(lay.layout.summary || {}), cols: 7, w: undefined } };
  // the coloured month calendar sits in the second row; the weather tile (no network in CI) stays out of the picture
  const first = ["date", "summary", "calendar", "holidays"].filter((w) => lay.groups[0].widgets.includes(w));
  const order = [...first, ...lay.groups[0].widgets.filter((w) => !first.includes(w))];
  const groups = [{ ...lay.groups[0], widgets: order }, ...lay.groups.slice(1)];
  const put = await api(page, "/api/dashboard/layout", { method: "PUT", body: { groups, known: lay.known, layout } });
  expect(put.status === 200, `layout: ${JSON.stringify(put)}`);
  await page.goto(BASE + "/");
  await page.waitForSelector("[data-widget='date'] .ov-date-up");
  const txt = await page.textContent("[data-widget='date'] .ov-date-up");
  expect(/Birthdays & reminders/.test(txt) && txt.includes(`${other.display_name}'s birthday`) && txt.includes("Office closed (sample)"), `today list: ${txt}`);
  const box = async (id) => (await page.$(`[data-widget='${id}'] .ov-card`)).boundingBox();
  const [a, b] = [await box("date"), await box("summary")];
  expect(Math.abs(a.y - b.y) < 2 && Math.abs(a.height - b.height) < 2, `row heights ${a.height} / ${b.height}`);
  await page.waitForSelector("[data-widget='calendar'] .ov-cal-day[data-cal]");
  const filled = await page.$$eval("[data-widget='calendar'] .ov-cal-day[data-cal]", (els) => els.map((e) => e.dataset.cal));
  expect(filled.includes("yellow"), `weekend filled: ${filled}`);
  await page.waitForTimeout(400);
  await cleanShot(page, { path: `${SHOTS}/calendar-overview.png`, clip: { x: 0, y: 0, width: 1280, height: 900 } });
});

await step("CAL-3 Calendar page: Month fills the range entry violet; weekday headers mark the weekend", async () => {
  await page.goto(BASE + "/calendar");
  await page.waitForSelector(".cal-big .ov-cal-day");
  if (plus(2).getMonth() !== today.getMonth()) await page.click("button[aria-label='Next month']");
  const cell = page.locator(`.cal-big .ov-cal-day[data-date='${iso(plus(2))}']`);
  await cell.waitFor();
  const c = await cell.getAttribute("data-cal");
  const bars = await cell.locator(".cal-bars i").evaluateAll((els) => els.map((e) => e.dataset.cal));
  expect(c === "violet" || bars.includes("violet"), `range day: fill ${c} bars ${bars}`);
  expect(await page.locator(".cal-big .ov-cal-wd.wk").count() === 2, "two weekend headers (Fri, Sat)");
  await page.click(`.cal-big .ov-cal-day[data-date='${iso(plus(2))}']`);
  expect((await page.textContent(".ov-cal-detail")).includes("Office closed (sample)"), "day detail lists the entry");
  await cleanShot(page, { path: `${SHOTS}/calendar-month.png` });
});

await step("CAL-4 the colour filter hides a calendar on this device only", async () => {
  await page.locator(".cal-filter label", { hasText: "Work days off (sample)" }).locator("input").uncheck();
  const c = await page.locator(`.cal-big .ov-cal-day[data-date='${iso(plus(2))}']`).getAttribute("data-cal");
  expect(c !== "violet", `still violet after unticking: ${c}`);
  await page.locator(".cal-filter label", { hasText: "Work days off (sample)" }).locator("input").check();
});

await step("CAL-5 Year view shows twelve months with coloured weekends", async () => {
  await page.click("[role='tab']:has-text('Year')");
  await page.waitForSelector(".cal-year .cal-mini");
  expect(await page.locator(".cal-year .cal-mini").count() === 12, "12 months");
  expect(await page.locator(".cal-year .ov-cal-day[data-cal='yellow']").count() >= 90, "weekends highlighted all year");
  await cleanShot(page, { path: `${SHOTS}/calendar-year.png` });
});

await step("CAL-6 Add reminder from the Calendar page puts it in My reminders and the Upcoming list", async () => {
  await page.click("[role='tab']:has-text('Upcoming')");
  await page.click("button:has-text('Add reminder')");
  await page.fill("#ce-title", "Renew car insurance (sample)");
  await page.fill("#ce-start", iso(plus(6)));
  await page.click(".modal button:has-text('Add entry')");
  await page.waitForSelector(".modal", { state: "detached" });
  await page.waitForSelector(".cal-page .ov-hols li:has-text('Renew car insurance (sample)')");
  const cals = (await api(page, "/api/calendar/calendars")).data.calendars;
  expect(cals.some((c) => c.name === "My reminders" && !c.family && c.entries === 1), JSON.stringify(cals.map((c) => [c.name, c.entries])));
});

await step("CAL-7 Admin Settings: weekend and family calendars card with entries dialog", async () => {
  await page.goto(BASE + "/settings/overview");
  await page.waitForSelector("#family-calendars table");
  const t = await page.textContent("#family-calendars");
  expect(t.includes("Family birthdays") && t.includes("Work days off (sample)") && t.includes("public holidays"), "rows listed");
  expect(await page.locator("#family-calendars .cal-wkdays button[aria-pressed='true']").count() === 2, "Fri + Sat pressed");
  await page.locator("#family-calendars tr", { hasText: "Work days off (sample)" }).locator("button:has-text('Entries')").click();
  await page.waitForSelector(".modal td:has-text('Office closed (sample)')");
  await page.click(".modal button:has-text('Done')");
  await page.evaluate(() => { const el = document.querySelector("#family-calendars"); window.scrollTo(0, el.getBoundingClientRect().top + window.scrollY - 90); });
  await page.waitForTimeout(300);
  await cleanShot(page, { path: `${SHOTS}/calendar-admin.png`, fullPage: false });
});

await step("CAL-8 My account → Calendar: own weekend override changes the highlighted days", async () => {
  await page.goto(BASE + "/settings/account?tab=calendar");
  await page.waitForSelector("#cal-dob");
  await page.check("label:has-text('My own weekend days') input");
  const tg = page.locator(".cal-wkdays");
  await tg.locator("button:has-text('Fri')").click();
  await tg.locator("button:has-text('Sun')").click();
  await page.click("#mine button:has-text('Save')");
  await page.waitForTimeout(500);
  const p = (await api(page, "/api/calendar/prefs")).data;
  expect(JSON.stringify(p.weekend) === '["sat","sun"]', `prefs: ${JSON.stringify(p)}`);
  await cleanShot(page, { path: `${SHOTS}/calendar-account.png` });
  const d = (await api(page, `/api/calendar/days?start=${iso(today)}&end=${iso(plus(6))}`)).data.days;
  expect(d.filter((x) => x.weekend).map((x) => new Date(x.date + "T00:00:00").getDay()).sort().join() === "0,6", "Sat + Sun");
  await api(page, "/api/calendar/prefs", { method: "PUT", body: { weekend: null } });
});

await step("SEARCH-1 inside Settings the search finds settings with their path and opens the card", async () => {
  await page.goto(BASE + "/settings/general");
  await page.waitForSelector(".search-scope");
  expect((await page.getAttribute("#global-search", "placeholder")) === "Search settings…", "placeholder");
  await page.fill("#global-search", "family calendars");
  await page.waitForSelector(".settings-suggest [role='option']:has-text('Weekend and family calendars')");
  const first = await page.textContent(".settings-suggest [role='option']");
  expect(first.includes("Weekend and family calendars") && first.includes("General › Overview & sign-in"), `first hit: ${first}`);
  await cleanShot(page, { path: `${SHOTS}/settings-search.png`, clip: { x: 0, y: 0, width: 1280, height: 560 } });
  await page.keyboard.press("Enter");
  await page.waitForURL((u) => u.pathname === "/settings/overview");
  await page.waitForSelector("#family-calendars");
});

await step("SEARCH-2 the chip (or Tab) switches to documents; outside Settings it searches documents", async () => {
  await page.goto(BASE + "/settings/general");
  await page.fill("#global-search", "sample");
  await page.waitForSelector(".settings-suggest");
  await page.keyboard.press("Tab");
  expect((await page.textContent(".search-scope")).includes("Documents"), "scope switched");
  await page.keyboard.press("Enter");
  await page.waitForURL((u) => u.pathname === "/search" && u.searchParams.get("q") === "sample");
  await page.waitForSelector(".search-scope", { state: "detached" });
  expect((await page.getAttribute("#global-search", "placeholder")) === "Search your documents", "documents placeholder");
});

await step("CAL-9 no page errors", async () => { expect(errors.length === 0, errors.join("; ")); });

// leave the shared instance as the other suites expect it
if (savedLayout) await api(page, "/api/dashboard/layout", { method: "PUT", body: { groups: savedLayout.groups, known: savedLayout.known, layout: savedLayout.layout } });
for (const id of created) await api(page, `/api/calendar/calendars/${id}`, { method: "DELETE" });
await api(page, `/api/family/members/${other.id}`, { method: "PATCH", body: { birth_date: "" } });
const mine = (await api(page, "/api/calendar/calendars")).data.calendars.filter((c) => !c.family);
for (const c of mine) await api(page, `/api/calendar/calendars/${c.id}`, { method: "DELETE" });

await browser.close();
fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 1));
console.log(`${results.length - failed} PASS, ${failed} FAIL`);
process.exit(failed ? 1 : 0);
