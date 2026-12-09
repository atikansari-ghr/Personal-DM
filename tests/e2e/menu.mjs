// Menu redesign in a real browser: the Personal | Admin Settings switch, highlighted menu items, grouped Admin Settings
// with highlighted sub-tabs, old Settings links, remembered pages, Help in both menus, phone layout, and what each role
// sees (main administrator, Administrator role, family member). Runs after flow.mjs on the same throw-away instance;
// synthetic data only.
//
// Usage: BASE=http://localhost:8000 node tests/e2e/menu.mjs
import { chromium } from "playwright";
import fs from "node:fs";

const BASE = process.env.BASE || "http://localhost:8000";
const PW = "Sample-Passw0rd!";
const SON_PW = "Son1-Own-Passw0rd"; // set by flow.mjs
const OPS_TMP = "Ops1-Temporary-Passw0rd!"; // synthetic Administrator-role account made here
const OPS_PW = "Ops1-Own-Sample-Passw0rd!";
const OUT = "tests/e2e/out/menu";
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

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const pageErrors = [];
async function session(user, password, viewport = { width: 1440, height: 900 }, mobile = false) {
  const ctx = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => { pageErrors.push(`${user}: ${e.message}`); console.log("pageerror", e.message); });
  await page.goto(BASE + "/login");
  const pwTab = page.locator("[role=tab]:has-text('Password')");
  if (await pwTab.count()) await pwTab.first().click();
  await page.fill("#username", user);
  await page.fill("#password", password);
  await page.click("button:has-text('Sign in')");
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000 });
  return { ctx, page };
}
const path = (page) => { const u = new URL(page.url()); return u.pathname + u.search; };
const navLabels = (page) => page.$$eval(".sidebar .nav a", (as) => as.map((a) => a.textContent.trim()));
const activeNav = (page) => page.$$eval(".sidebar .nav a.active", (as) => as.map((a) => a.textContent.trim()));
const activeTab = (page) => page.$$eval("main nav.tabs a.active", (as) => as.map((a) => a.textContent.trim()));
const until = async (page, read, want, what) => {
  let got;
  for (let i = 0; i < 50; i++) { got = await read(page); if (JSON.stringify(got) === JSON.stringify(want)) return; await page.waitForTimeout(200); }
  throw new Error(`${what}: ${JSON.stringify(got)} (expected ${JSON.stringify(want)})`);
};
const pressed = (page) => page.$$eval(".menu-switch button[aria-pressed=true]", (bs) => bs.map((b) => b.textContent.trim()));
// the page settled: no loading skeleton left, no error card
async function settled(page) {
  await page.waitForLoadState("networkidle").catch(() => {});
  await page.waitForFunction(() => !document.querySelector("main .skeleton"), null, { timeout: 15000 }).catch(() => {});
  const err = await page.locator("main :text('Something went wrong')").count();
  expect(!err, `error shown on ${page.url()}`);
}

const GROUPS = [
  ["General", "/settings/general", ["General", "Overview & sign-in"]],
  ["Family & Users", "/settings/family", []],
  ["Security & Access", "/settings/security", ["Security", "Authentication", "Connections"]],
  ["Documents & OCR", "/settings/documents", ["Documents & folders", "OCR & processing", "AI"]],
  ["Activity & Health", "/settings/activity", ["Health & audit log", "Login audit", "Sign-in map & Trusted Zones", "Traffic analytics", "Performance"]],
  ["Notifications", "/settings/notifications", []],
  ["Backup & Recovery", "/settings/backup", []],
  ["Offline & PWA", "/settings/offline", []],
  ["System", "/settings/system", []],
];
const TAB_URL = {
  "General": "/settings/general", "Overview & sign-in": "/settings/overview", "Security": "/settings/security",
  "Authentication": "/settings/authentication", "Connections": "/settings/connections", "Documents & folders": "/settings/documents",
  "OCR & processing": "/settings/processing", "AI": "/settings/ai", "Health & audit log": "/settings/activity",
  "Login audit": "/settings/activity?view=logins", "Sign-in map & Trusted Zones": "/settings/activity?view=map",
  "Traffic analytics": "/settings/activity?view=traffic", "Performance": "/settings/performance",
};

const admin = await session("admin", PW);
const page = admin.page;

await step("MENU-1 main administrator: Personal menu by default, switch shown, Overview highlighted with an outline", async () => {
  await page.goto(BASE + "/");
  await page.waitForSelector(".menu-switch");
  expect(JSON.stringify(await pressed(page)) === '["Personal"]', `switch: ${await pressed(page)}`);
  const labels = await navLabels(page);
  for (const l of ["Overview", "Folders", "Shared with me", "OCR review", "Offline access", "Recovery", "Notifications", "Archive", "My account", "Help & Guides"])
    expect(labels.some((x) => x.startsWith(l)), `Personal menu lacks ${l}: ${labels}`);
  expect(!labels.some((x) => x === "Settings"), "the old Settings item is still listed");
  expect(JSON.stringify(await activeNav(page)) === '["Overview"]', `active: ${await activeNav(page)}`);
  const st = await page.$eval(".sidebar .nav a.active", (a) => { const c = getComputedStyle(a); return { b: c.borderTopColor, w: c.borderTopWidth, bg: c.backgroundColor }; });
  expect(st.w === "1px" && st.b !== "rgba(0, 0, 0, 0)" && st.bg !== "rgba(0, 0, 0, 0)", `highlight style: ${JSON.stringify(st)}`);
  await page.screenshot({ path: `${OUT}/personal.png` });
});

await step("MENU-2 Personal menu items open their pages and become the highlighted item", async () => {
  for (const [label, url] of [["Folders", "/folders"], ["Shared with me", "/shared"], ["OCR review", "/ocr-review"], ["Offline access", "/offline"],
    ["Recovery", "/recovery"], ["Notifications", "/notifications"], ["Archive", "/archive"], ["My account", "/settings/account"], ["Overview", "/"]]) {
    await page.click(`.sidebar .nav a:has-text('${label}')`);
    await page.waitForURL((u) => (url === "/folders" ? u.pathname.startsWith(url) : u.pathname === url));  // Folders opens the last folder
    await settled(page);
    await until(page, async (p) => (await activeNav(p)).map((x) => x.replace(/\d+$/, "").trim()), [label], `${label}: active`);
    expect(JSON.stringify(await pressed(page)) === '["Personal"]', `${label}: switch moved to ${await pressed(page)}`);
  }
  await page.click(".sidebar .nav a:has-text('My account')");
  await page.waitForSelector("main h1:has-text('My account')");
  expect(!(await page.locator("main nav.tabs[aria-label$='sections']").count()), "My account shows admin sub-tabs");
});

await step("MENU-3 Admin Settings: nine groups, General first and highlighted, sub-tabs highlighted", async () => {
  await page.click(".menu-switch button:has-text('Admin Settings')");
  await page.waitForURL((u) => u.pathname === "/settings/general");
  await page.waitForSelector("main .setting-row");
  expect(JSON.stringify(await pressed(page)) === '["Admin Settings"]', "switch did not move to Admin Settings");
  const labels = await navLabels(page);
  expect(JSON.stringify(labels) === JSON.stringify([...GROUPS.map((g) => g[0]), "Help & Guides"]), `admin menu: ${labels}`);
  expect(JSON.stringify(await activeNav(page)) === '["General"]', `active: ${await activeNav(page)}`);
  expect(JSON.stringify(await activeTab(page)) === '["General"]', `tab: ${await activeTab(page)}`);
  expect(await page.locator("main h1:has-text('General')").count() === 1, "page title is not the group name");
  const st = await page.$eval("main nav.tabs a.active", (a) => { const c = getComputedStyle(a); return { b: c.borderTopColor, w: c.borderTopWidth, bg: c.backgroundColor, cur: a.getAttribute("aria-current") }; });
  expect(st.w === "1px" && st.b !== "rgba(0, 0, 0, 0)" && st.bg !== "rgba(0, 0, 0, 0)" && st.cur === "page", `sub-tab style: ${JSON.stringify(st)}`);
  await page.screenshot({ path: `${OUT}/admin-general.png` });
});

await step("MENU-4 every Admin Settings group and sub-tab opens its page with the right highlight", async () => {
  for (const [label, url, tabs] of GROUPS) {
    await page.click(`.sidebar .nav a:has-text('${label}')`);
    await page.waitForURL((u) => u.pathname + u.search === url);
    await settled(page);
    await until(page, activeNav, [label], `${label}: active`);
    expect(await page.locator(`main h1:has-text('${label}')`).count() === 1, `${label}: page title`);
    const shown = await page.$$eval("main nav.tabs[aria-label$='sections'] a", (as) => as.map((a) => a.textContent.trim()));
    expect(JSON.stringify(shown) === JSON.stringify(tabs), `${label}: sub-tabs ${shown}`);
    expect(await page.locator("main .card, main .setting-row, main table, main form").count() > 0, `${label}: page content missing`);
    for (const t of tabs) {
      await page.click(`main nav.tabs[aria-label$='sections'] a:has-text('${t}')`);
      await page.waitForURL((u) => u.pathname + u.search === TAB_URL[t]);
      await settled(page);
      await until(page, activeTab, [t], `${label} → ${t}: tab`);
      expect(JSON.stringify(await activeNav(page)) === JSON.stringify([label]), `${label} → ${t}: sidebar ${await activeNav(page)}`);
      expect(await page.locator("main .card, main .setting-row, main table, main form").count() > 0, `${label} → ${t}: content missing`);
    }
  }
  await page.goto(BASE + "/settings/security");
  await settled(page);
  await page.screenshot({ path: `${OUT}/admin-security.png` });
});

await step("MENU-5 old Settings links still open the right group, sub-tab and view", async () => {
  for (const [url, group, tab] of [["/settings/authentication", "Security & Access", "Authentication"], ["/settings/connections", "Security & Access", "Connections"],
    ["/settings/ai", "Documents & OCR", "AI"], ["/settings/overview", "General", "Overview & sign-in"], ["/settings/activity?view=logins", "Activity & Health", "Login audit"],
    ["/settings/performance", "Activity & Health", "Performance"]]) {
    await page.goto(BASE + url);
    await settled(page);
    await until(page, activeNav, [group], `${url}: sidebar`);
    await until(page, activeTab, [tab], `${url}: tab`);
    expect(JSON.stringify(await pressed(page)) === '["Admin Settings"]', `${url}: switch`);
  }
  await page.goto(BASE + "/settings");
  await page.waitForURL((u) => u.pathname === "/settings/general");
  await page.goto(BASE + "/settings/storage");
  await page.waitForURL((u) => u.pathname === "/settings/backup" && u.search.includes("view=destinations"));
  expect(JSON.stringify(await activeNav(page)) === '["Backup & Recovery"]', "storage link: sidebar");
  await page.goto(BASE + "/settings/no-such-section");
  await page.waitForURL((u) => u.pathname === "/settings/account");
});

await step("MENU-6 switching menus returns to the last page used in each", async () => {
  await page.goto(BASE + "/folders");
  await settled(page);
  await page.goto(BASE + "/settings/connections");
  await settled(page);
  await page.click(".menu-switch button:has-text('Personal')");
  await page.waitForURL((u) => u.pathname.startsWith("/folders"));
  await until(page, activeNav, ["Folders"], "back in Personal");
  await page.click(".menu-switch button:has-text('Admin Settings')");
  await page.waitForURL((u) => u.pathname === "/settings/connections");
  await until(page, activeTab, ["Connections"], "Connections tab restored");
  // browser Back/Forward keep the menu in step with the page
  await page.goBack();
  await page.waitForURL((u) => u.pathname.startsWith("/folders"));
  expect(JSON.stringify(await pressed(page)) === '["Personal"]', "Back did not return to the Personal menu");
  await page.goForward();
  await page.waitForURL((u) => u.pathname === "/settings/connections");
  expect(JSON.stringify(await pressed(page)) === '["Admin Settings"]', "Forward did not return to Admin Settings");
});

await step("MENU-7 Help & Guides is in both menus and keeps the menu in use", async () => {
  await page.click(".sidebar .nav a:has-text('Help & Guides')");
  await page.waitForURL((u) => u.pathname === "/help");
  await until(page, activeNav, ["Help & Guides"], "help active");
  expect(JSON.stringify(await pressed(page)) === '["Admin Settings"]', "Help switched away from Admin Settings");
  await page.goto(BASE + "/");
  await settled(page);
  await page.click(".sidebar .nav a:has-text('Help & Guides')");
  await page.waitForURL((u) => u.pathname === "/help");
  await until(page, activeNav, ["Help & Guides"], "help active (Personal)");
  expect(JSON.stringify(await pressed(page)) === '["Personal"]', "Help switched away from Personal");
  // keyboard: the switch buttons are reachable and work with Enter
  await page.focus(".menu-switch button:has-text('Admin Settings')");
  await page.keyboard.press("Enter");
  await page.waitForURL((u) => u.pathname.startsWith("/settings/"));
  await until(page, pressed, ["Admin Settings"], "keyboard switch");
});

await step("MENU-8 every theme: highlighted item and sub-tab stay readable", async () => {
  const contrast = (fg, bg) => {
    const lum = (c) => { const [r, g, b] = c.match(/[\d.]+/g).slice(0, 3).map(Number).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x); return (a + 0.05) / (b + 0.05);
  };
  const before = (await api(page, "/api/session")).data.preferences?.theme;
  for (const theme of ["green", "blue", "dark", "mono", "glass_light", "glass_dark"]) {
    await page.goto(BASE + "/settings/authentication");
    await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), theme);
    await page.waitForTimeout(150);
    const c = await page.evaluate(() => {
      const solid = (el) => { for (let e = el; e; e = e.parentElement) { const b = getComputedStyle(e).backgroundColor; if (b && !b.endsWith(", 0)") && b !== "transparent") return b; } return getComputedStyle(document.documentElement).backgroundColor; };
      const n = document.querySelector(".sidebar .nav a.active"), t = document.querySelector("main nav.tabs a.active"), s = document.querySelector(".menu-switch button[aria-pressed=true]");
      return [[getComputedStyle(n).color, solid(n)], [getComputedStyle(t).color, solid(t)], [getComputedStyle(s).color, solid(s)]];
    });
    for (const [i, [fg, bg]] of c.entries()) {
      const r = contrast(fg, bg.replace(/rgba\(([^)]+),\s*[\d.]+\)/, "rgb($1)"));
      expect(r >= 4.5, `${theme}: ${["menu item", "sub-tab", "switch"][i]} contrast ${r.toFixed(2)} (${fg} on ${bg})`);
    }
    if (theme === "dark") await page.screenshot({ path: `${OUT}/admin-dark.png` });
  }
  if (before) await page.evaluate((t) => document.documentElement.setAttribute("data-theme", t), before);
});

await admin.ctx.close();

await step("MENU-9 phone: menu opens, switch works, no sideways scrolling, sub-tabs scroll inside their bar", async () => {
  const s = await session("admin", PW, { width: 390, height: 844 }, true);
  await s.page.goto(BASE + "/");
  await s.page.click("button[aria-label='Open menu']");
  await s.page.waitForSelector(".sidebar.open .menu-switch");
  await s.page.click(".sidebar.open .menu-switch button:has-text('Admin Settings')");
  await s.page.waitForURL((u) => u.pathname.startsWith("/settings/"));
  await s.page.click("button[aria-label='Open menu']");
  await s.page.waitForSelector(".sidebar.open .nav a:has-text('Activity & Health')");
  await s.page.click(".sidebar.open .nav a:has-text('Activity & Health')");
  await s.page.waitForURL((u) => u.pathname === "/settings/activity");
  await settled(s.page);
  const m = await s.page.evaluate(() => {
    const bar = document.querySelector("main nav.tabs[aria-label$='sections']");
    return { over: document.documentElement.scrollWidth - window.innerWidth, barW: bar.getBoundingClientRect().width, barScroll: bar.scrollWidth > bar.clientWidth, closed: !document.querySelector(".sidebar.open") };
  });
  expect(m.over <= 1, `page scrolls sideways by ${m.over}px`);
  expect(m.barW <= 390 && m.barScroll, `sub-tab bar: ${JSON.stringify(m)}`);
  expect(m.closed, "menu stayed open after choosing a page");
  await s.page.click("main nav.tabs a:has-text('Performance')");
  await s.page.waitForURL((u) => u.pathname === "/settings/performance");
  await until(s.page, activeTab, ["Performance"], "phone: Performance tab");
  // the chosen sub-tab is scrolled into view inside its bar
  await s.page.goto(BASE + "/settings/activity?view=traffic");
  await until(s.page, activeTab, ["Traffic analytics"], "phone: Traffic tab");
  await s.page.waitForTimeout(300);
  const vis = await s.page.$eval("main nav.tabs a.active", (a) => { const r = a.getBoundingClientRect(), b = a.parentElement.getBoundingClientRect(); return r.left >= b.left - 1 && r.right <= b.right + 1; });
  expect(vis, "active sub-tab is hidden in the scrolling bar");
  await s.page.screenshot({ path: `${OUT}/phone-admin.png` });
  await s.ctx.close();
});

await step("MENU-10 family member: no switch, no admin pages, My account in the Personal menu", async () => {
  const s = await session("son1", SON_PW);
  await s.page.goto(BASE + "/");
  await s.page.waitForSelector(".sidebar .nav a:has-text('My account')");
  expect(!(await s.page.locator(".menu-switch").count()), "family member sees the Personal | Admin Settings switch");
  expect(!(await s.page.locator(".sidebar a[href^='/settings/']:not([href='/settings/account'])").count()), "family member sees admin links");
  await s.page.goto(BASE + "/settings");
  await s.page.waitForURL((u) => u.pathname === "/settings/account");
  await s.page.waitForSelector("main h1:has-text('My account')");
  for (const sec of ["backup", "authentication", "system", "general"]) {
    await s.page.goto(BASE + `/settings/${sec}`);
    await s.page.waitForURL((u) => u.pathname === "/settings/account");
  }
  expect(JSON.stringify(await activeNav(s.page)) === '["My account"]', `active: ${await activeNav(s.page)}`);
  await s.ctx.close();
});

await step("MENU-11 Administrator role: switch shown, only Users, Security, Performance and System", async () => {
  const a = await session("admin", PW);
  let r = (await api(a.page, "/api/family/members")).data.members.find((m) => m.username === "ops1");
  if (!r) {
    const c = await api(a.page, "/api/family/members", { body: { username: "ops1", display_name: "Ops Sample", password: OPS_TMP } });
    expect(c.status === 201, `create ops1: ${c.status} ${JSON.stringify(c.data).slice(0, 200)}`);
    r = c.data.member;
  }
  const u = await api(a.page, `/api/family/members/${r.id}`, { method: "PATCH", body: { is_admin: true, is_active: true } });
  expect(u.status === 200 && u.data.is_admin, `make ops1 an Administrator: ${u.status} ${JSON.stringify(u.data).slice(0, 200)}`);
  await a.ctx.close();
  // first sign-in uses the temporary password and must choose an own one; a re-run signs in with that
  const fresh = r.must_change_password !== false;
  const s = await session("ops1", fresh ? OPS_TMP : OPS_PW);
  if (fresh) {
    await s.page.waitForSelector("text=Set your own password");
    await s.page.fill("#cur", OPS_TMP);
    await s.page.fill("#npw", OPS_PW);
    await s.page.fill("#npw2", OPS_PW);
    await s.page.click("button:has-text('Change password')");
    await s.page.waitForSelector("text=Good");
  }
  await s.page.goto(BASE + "/");
  await settled(s.page);
  await s.page.waitForSelector(".menu-switch");
  await s.page.click(".menu-switch button:has-text('Admin Settings')");
  await s.page.waitForURL((x) => x.pathname === "/settings/family");
  await until(s.page, navLabels, ["Users", "Security & Access", "Activity & Health", "System", "Help & Guides"], "ops1 admin menu");
  await s.page.click(".sidebar .nav a:has-text('Security & Access')");
  await s.page.waitForURL((x) => x.pathname === "/settings/security");
  expect(!(await s.page.locator("main nav.tabs[aria-label$='sections']").count()), "single-section group shows sub-tabs");
  await s.page.click(".sidebar .nav a:has-text('Activity & Health')");
  await s.page.waitForURL((x) => x.pathname === "/settings/performance");
  for (const sec of ["authentication", "backup", "activity"]) {
    await s.page.goto(BASE + `/settings/${sec}`);
    await s.page.waitForURL((x) => x.pathname === "/settings/account");
  }
  await s.ctx.close();
  // leave the instance as it was for the suites after this one
  const b = await session("admin", PW);
  await api(b.page, `/api/family/members/${r.id}`, { method: "PATCH", body: { is_admin: false, is_active: false } });
  await b.ctx.close();
});

await step("MENU-12 no script errors on any page visited", async () => {
  expect(pageErrors.length === 0, pageErrors.slice(0, 5).join(" | "));
});

await browser.close();
fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 2));
console.log(`${results.length - failed} PASS, ${failed} FAIL`);
process.exit(failed ? 1 : 0);
