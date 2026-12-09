// Change Set AC in a real browser: Face ID / fingerprint passkeys, protected folders, app lock and sealed offline
// copies. Chromium's virtual authenticator stands in for Face ID / Touch ID / Android fingerprint: an internal
// (platform) authenticator with user verification and the PRF extension, exactly what the installed app uses on a
// phone. Runs after flow.mjs on the same throw-away instance; synthetic data only.
//
// Usage: BASE=http://localhost:8000 node tests/e2e/protected.mjs
import { chromium } from "playwright";
import fs from "node:fs";
import { cleanShot } from "./shotguard.mjs";

const BASE = process.env.BASE || "http://localhost:8000";
const PW = "Sample-Passw0rd!";
const OUT = "tests/e2e/out/protected";
const SHOTS = process.env.PUBLIC_SHOTS || "docs/images/screenshots"; // guide images (synthetic data only)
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

// a small valid PDF (synthetic text only)
const PDF = `%PDF-1.4
1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj
2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj
3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 144]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj
4 0 obj<</Length 58>>stream
BT /F1 18 Tf 20 70 Td (SAMPLE BANK STATEMENT) Tj ET
endstream endobj
5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj
trailer<</Root 1 0 R>>
%%EOF`;
const upload = (page, folder, name) => page.evaluate(async ([folder, name, pdf]) => {
  const csrf = decodeURIComponent((document.cookie.match(/pd_csrftoken=([^;]+)/) || [])[1] || "");
  const fd = new FormData();
  fd.append("folder", folder);
  fd.append("files", new File([pdf], name, { type: "application/pdf" }));
  const r = await fetch("/api/documents", { method: "POST", body: fd, headers: { "X-CSRFToken": csrf } });
  return r.status;
}, [folder, name, PDF]);

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || undefined });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2, acceptDownloads: true });
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
// Face ID / fingerprint stand-in: platform authenticator, user verification succeeds, PRF supported
const cdp = await ctx.newCDPSession(page);
await cdp.send("WebAuthn.enable");
const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", { options: {
  protocol: "ctap2", ctap2Version: "ctap2_1", transport: "internal", hasResidentKey: true, hasUserVerification: true,
  isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } });

await page.goto(BASE + "/login");
await page.fill("#username", "admin");
await page.fill("#password", PW);
await page.click("button:has-text('Sign in')");
await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 30000 });

const me = (await api(page, "/api/session")).data.user;
const root = (await api(page, "/api/folders")).data.folders.find((f) => f.kind === "personal_root" && f.owner === me.id);
const finance = (await api(page, "/api/folders", { body: { parent: root.id, name: "Finance (sample)" } })).data;
const plain = (await api(page, "/api/folders", { body: { parent: root.id, name: "Travel (sample)" } })).data;
await upload(page, finance.id, "Bank statement March (sample).pdf");
await upload(page, plain.id, "Boarding pass (sample).pdf");
const docsIn = async (folder) => (await api(page, `/api/documents?folder=${folder}`)).data.documents.map((d) => d.title);

await step("AT-AC1 a Face ID / fingerprint passkey is registered on this device (user verification)", async () => {
  const r = await page.evaluate(async () => {
    const csrf = decodeURIComponent((document.cookie.match(/pd_csrftoken=([^;]+)/) || [])[1] || "");
    const post = (b) => fetch("/api/me/passkeys", { method: "POST", headers: { "Content-Type": "application/json", "X-CSRFToken": csrf }, body: JSON.stringify(b) }).then((r) => r.json());
    const o = await post({ step: "options" });
    const buf = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
    const b64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    const cred = await navigator.credentials.create({ publicKey: { ...o, challenge: buf(o.challenge), user: { ...o.user, id: buf(o.user.id) },
      excludeCredentials: [], authenticatorSelection: { ...o.authenticatorSelection, authenticatorAttachment: "platform" }, extensions: { credProps: true, prf: {} } } });
    return post({ name: "Face ID (virtual)", credential: { id: cred.id, rawId: b64u(cred.rawId), type: cred.type, clientExtensionResults: {},
      response: { clientDataJSON: b64u(cred.response.clientDataJSON), attestationObject: b64u(cred.response.attestationObject), transports: ["internal"] } } });
  });
  expect(!r.error, JSON.stringify(r));
  const s = (await api(page, "/api/session")).data;
  expect(s.user.passkey_count >= 1, "passkey counted");
});

await step("AT-AD remembered account: signed in with Remember me, it is listed on the Passkey tab; tapping it signs in with Face ID", async () => {
  await page.goto(`${BASE}/`); // loads the session: the remembered entry picks up the passkey just added
  await page.waitForSelector("text=Good");
  const known = await page.evaluate(() => JSON.parse(localStorage.getItem("pd-known-accounts") || "[]"));
  expect(known.length === 1 && known[0].username === "admin" && known[0].passkeys.length >= 1, `remembered ${JSON.stringify(known).slice(0, 200)}`);
  await api(page, "/api/auth/logout", { body: {} });
  await page.goto(`${BASE}/login`);
  await page.waitForSelector("[role=tab]#tab-passkey[aria-selected=true]"); // Passkey first on this device
  await page.waitForSelector(".lx-account.on >> text=admin");
  expect(await page.isVisible(".lx-account >> text=Another account"), "Another account offered");
  await cleanShot(page, { path: `${OUT}/remembered-account.png` });
  await page.click("button:has-text('Continue with Passkey')");
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 });
  await page.waitForSelector("text=Good");
});

await step("AT-AC2 protect a folder from its menu: it locks at once, contents hidden everywhere", async () => {
  await page.goto(`${BASE}/folders/${finance.id}`);
  await page.waitForSelector(`text=Bank statement March (sample)`);
  await page.click("button[aria-label='Folder actions']");
  await page.click("[role=menuitem]:has-text('Protect with Face ID / password')");
  await page.click("[role=dialog] button:has-text('Protect folder')");
  await page.waitForSelector(`[data-protected-panel='${finance.id}']`);
  expect(await page.isVisible(".tree .lock-mark.locked"), "lock shown in the tree");
  expect((await docsIn(finance.id)).length === 0, "no documents listed while locked");
  const search = (await api(page, "/api/documents?q=statement")).data.documents.map((d) => d.title);
  expect(!search.some((t) => t.includes("Bank statement")), `search leaks ${search}`);
  await page.evaluate(() => document.querySelectorAll(".toast").forEach((t) => t.remove()));
  await cleanShot(page, { path: `${SHOTS}/protected-folder-locked.png` });
});

await step("AT-AC2 unlock with the password; Lock now locks it again", async () => {
  await page.fill(`#unlock-pw-${finance.id}`, PW);
  await page.click("button:has-text('Unlock with password')");
  await page.waitForSelector("text=Bank statement March (sample)");
  expect(await page.isVisible(".tree .lock-mark.open"), "open lock in the tree");
  await page.click("button[aria-label='Folder actions']");
  await page.click("[role=menuitem]:has-text('Lock now')");
  await page.waitForSelector(`[data-protected-panel='${finance.id}']`);
});

await step("AT-AC2 unlock with Face ID / fingerprint (passkey, user verification required)", async () => {
  await page.click("[data-unlock-passkey]");
  await page.waitForSelector("text=Bank statement March (sample)");
  await cleanShot(page, { path: `${OUT}/unlocked-folder.png` });
});

await step("AT-AC2 the folder locks again when the app goes to the background", async () => {
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForTimeout(800);
  await page.evaluate(() => { Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true }); });
  expect((await docsIn(finance.id)).length === 0, "locked after going to the background");
  await page.reload();
  await page.waitForSelector(`[data-protected-panel='${finance.id}']`);
});

await step("AT-AC4 protected folders offline: set up with Face ID (PRF), copies are sealed on the device", async () => {
  // a device exists once anything is made available offline
  await page.goto(`${BASE}/folders/${plain.id}`);
  await page.waitForSelector("text=Boarding pass (sample)");
  await page.click("button[aria-label='Folder actions']");
  await page.click("[role=menuitem]:has-text('Make available offline')");
  await page.click("[role=dialog] button:has-text('Make available offline')");
  await page.waitForSelector("[role=dialog]", { state: "detached", timeout: 30000 }); // selection registered on the server
  await page.goto(`${BASE}/offline`);
  await page.waitForSelector("[data-setup-sealed]", { timeout: 20000 });
  await page.click("[data-setup-sealed]");
  await page.waitForSelector("[data-protected-offline] >> text=Set up on this device", { timeout: 20000 });
  // unlock the folder online and make it available offline
  await page.goto(`${BASE}/folders/${finance.id}`);
  await page.click("[data-unlock-passkey]");
  await page.waitForSelector("text=Bank statement March (sample)");
  await page.click("button[aria-label='Folder actions']");
  await page.click("[role=menuitem]:has-text('Make available offline')");
  await page.click("[role=dialog] button:has-text('Make available offline')");
  await page.waitForSelector("[role=dialog]", { state: "detached", timeout: 30000 }); // selection registered on the server
  // move inside the app, as a person would: reloading the page counts as leaving it and locks protected folders
  await page.click(".sidebar a[href='/offline']");
  await page.waitForSelector("[data-protected-offline]");
  await page.waitForTimeout(1500);
  await page.click("button:has-text('Sync now')").catch(() => undefined);
  await page.waitForFunction(() => Object.keys(localStorage).some((k) => k.startsWith("pd-offline-index-") && (localStorage.getItem(k) || "").includes("Protected document")
    && JSON.parse(localStorage.getItem(k)).items && Object.values(JSON.parse(localStorage.getItem(k)).items).some((i) => i.sealed && i.status === "available")), null, { timeout: 60000 })
    .catch(async (e) => {
      const state = await page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("pd-offline")).map((k) => `${k}=${(localStorage.getItem(k) || "").slice(0, 1500)}`).join("\n"));
      throw new Error(`${e.message}\n${state}`);
    });
  const leak = await page.evaluate(async () => {
    const index = Object.keys(localStorage).filter((k) => k.startsWith("pd-offline")).map((k) => localStorage.getItem(k)).join(" ");
    const out = { indexHasTitle: index.includes("Bank statement"), plainPdf: 0, sealed: 0 };
    for (const name of await caches.keys()) {
      if (!name.startsWith("pd-offline-")) continue;
      const cache = await caches.open(name);
      for (const req of await cache.keys()) {
        const head = new Uint8Array((await (await cache.match(req)).arrayBuffer()).slice(0, 5));
        if (String.fromCharCode(...head) === "%PDF-") out.plainPdf++; else out.sealed++;
      }
    }
    return out;
  });
  expect(!leak.indexHasTitle, "title stored in clear text");
  expect(leak.sealed >= 1 && leak.plainPdf <= 1, `cache contents ${JSON.stringify(leak)} (only the unprotected copy may be a plain PDF)`);
});

await step("AT-AC4 offline: protected copies open only after Face ID / fingerprint, without a connection", async () => {
  try { await offlineStep(); } finally { await ctx.setOffline(false); }
  // guide image: still unlocked, back online so the shell's images load again
  await page.evaluate(() => document.querySelectorAll("img").forEach((i) => { const s = i.src; i.src = ""; i.src = s; }));
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(800);
  await cleanShot(page, { path: `${SHOTS}/protected-offline.png` });
});
async function offlineStep() {
  await page.evaluate(() => window.dispatchEvent(new Event("pd:sealed-locked")));
  await ctx.setOffline(true);
  await page.goto(`${BASE}/offline`).catch(() => undefined);
  await page.waitForSelector("[data-unlock-sealed]", { timeout: 20000 });
  expect(!(await page.isVisible("text=Bank statement March (sample)")), "title visible before unlocking");
  await page.click("[data-unlock-sealed]");
  await page.waitForSelector("text=Bank statement March (sample)", { timeout: 15000 });
  // record what the app opens (a new window's address is not reliable to read in headless CI) and read it back:
  // the decrypted copy must be the original PDF again
  await page.evaluate(() => {
    window.__opened = []; window.__blobs = new Map();
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (b) => { const u = create(b); window.__blobs.set(u, b); return u; };
    window.open = (u) => { window.__opened.push(String(u)); return null; };
  });
  await page.click("[data-offline-doc] >> text=Bank statement March (sample) >> xpath=ancestor::*[@data-offline-doc][1] >> button:has-text('Open')");
  await page.waitForFunction(() => window.__opened.length > 0, null, { timeout: 15000 });
  const opened = await page.evaluate(async () => {
    const url = window.__opened[0];
    const blob = window.__blobs.get(url); // read the Blob itself: no request, works offline
    const head = blob ? new Uint8Array((await blob.arrayBuffer()).slice(0, 5)) : new Uint8Array();
    return { url, head: String.fromCharCode(...head) };
  });
  expect(opened.url.startsWith("blob:") && opened.head === "%PDF-", `opened ${JSON.stringify(opened)}`);
}

await step("AT-AC3 app lock: reopening the app after the lock time shows the lock screen; Face ID unlocks", async () => {
  await api(page, "/api/settings", { method: "PUT", body: { values: { "me.app_lock": "all", "me.app_lock_minutes": 1 } } });
  await page.goto(`${BASE}/`);
  await page.waitForSelector("text=Good");
  await page.goto("about:blank"); // the app is closed / in the background
  await page.waitForTimeout(65_000);
  await page.goto(`${BASE}/folders`);
  await page.waitForSelector("[data-app-lock]", { timeout: 20000 });
  expect((await api(page, "/api/folders")).status === 423, "the server refuses data while locked");
  await cleanShot(page, { path: `${SHOTS}/app-lock.png` });
  await page.click("[data-applock-passkey]");
  await page.waitForSelector("[data-app-lock]", { state: "detached", timeout: 20000 });
  expect((await api(page, "/api/folders")).status === 200, "unlocked");
  await api(page, "/api/settings", { method: "PUT", body: { values: { "me.app_lock": "off" } } });
});

await step("AT-AC1 a touch-only security key (no user verification) cannot unlock a protected folder", async () => {
  await cdp.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified: false });
  await api(page, "/api/folders/lock", { body: {} });
  await page.goto(`${BASE}/folders/${finance.id}`);
  await page.waitForSelector(`[data-protected-panel='${finance.id}']`);
  await page.click("[data-unlock-passkey]");
  await page.waitForTimeout(2500);
  expect(await page.isVisible(`[data-protected-panel='${finance.id}']`), "still locked");
  await cdp.send("WebAuthn.setUserVerified", { authenticatorId, isUserVerified: true });
});

// leave the shared test instance as other suites expect it: no passkey on the administrator (it would ask for it at
// sign-in), the test folders unprotected
await api(page, "/api/folders/lock", { body: {} });
for (const p of ((await api(page, "/api/me/passkeys")).data?.passkeys || [])) await api(page, `/api/me/passkeys/${p.id}`, { method: "DELETE" });
await api(page, `/api/folders/${finance.id}/unlock`, { body: { password: PW } });
await api(page, `/api/folders/${finance.id}/protection`, { body: { protected: false } });

await browser.close();
fs.writeFileSync(`${OUT}/results.json`, JSON.stringify(results, null, 1));
console.log(`${results.length - failed} PASS, ${failed} FAIL`);
process.exit(failed ? 1 : 0);
