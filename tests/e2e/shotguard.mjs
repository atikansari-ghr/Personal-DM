// Shared check run before every screenshot that is published in the guides or the CI artifact: no unexpected error
// banner and no raw technical error text may end up in a picture that documents how the app looks.

// Screenshots that show an error state on purpose; their captions say so.
export const SHOWS_ERROR_ON_PURPOSE = new Set([
  "maintenance-upgrade-failed.png", // the guide explains a failed upgrade (scripted demonstration, the version keeps running)
]);

const TECHNICAL_ERROR = [
  /allowCredentials/i,
  /\b(TypeError|ReferenceError|SyntaxError|NotSupportedError|NotAllowedError|InvalidStateError)\b/,
  /Failed to fetch/i,
  /Traceback \(most recent/,
  /Internal Server Error/i,
  /\[object Object\]/,
  /(?<![\w-])(undefined|NaN)(?![\w-])/,
];

/** Throws when the page shows an error banner (unless `file` is listed above) or technical error text. */
export async function assertNoErrorOnScreen(page, file) {
  const name = String(file).split("/").pop();
  const q = await page.evaluate(() => ({
    text: document.body.innerText,
    errors: [...document.querySelectorAll(".alert.error, .viewer-error, [role=alert].error")]
      .filter((el) => el.offsetParent && el.textContent.trim())
      .map((el) => el.textContent.trim().slice(0, 100)),
  }));
  // late toasts (a request that answered after the page settled) are transient and never part of a documented screen
  await page.evaluate(() => document.querySelectorAll(".toast").forEach((t) => t.remove()));
  if (q.errors.length && !SHOWS_ERROR_ON_PURPOSE.has(name)) throw new Error(`${name}: error banner visible: "${q.errors[0]}"`);
  for (const re of TECHNICAL_ERROR) {
    const m = q.text.match(re);
    if (m) throw new Error(`${name}: technical error text visible: "${m[0]}"`);
  }
}

/** page.screenshot after the check; the same options object. */
export async function cleanShot(page, opts) {
  await assertNoErrorOnScreen(page, opts.path);
  return page.screenshot(opts);
}
