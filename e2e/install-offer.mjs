// The install offer and the service worker, in the browsers that matter for
// them: Chrome on an Android phone, Safari on an iPhone, and Chrome on a
// desktop. Chrome sends `beforeinstallprompt` only to a profile that can
// install an app, which a test context is not, so the Chrome scenarios send
// the page one of their own.
//
// Serves dist/ from a loopback port of its own, so that it can cut the
// network, and never contacts production.
//
//   npm run build && node e2e/install-offer.mjs
//
// Needs Chromium and WebKit: `npx playwright install chromium webkit`.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, devices, webkit } from "playwright";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/vnd.microsoft.icon",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".woff2": "font/woff2",
};
// While this is false the server drops every connection, as a network would
// that has gone away.
let reachable = true;
const server = createServer(async (request, response) => {
  if (!reachable) return request.socket.destroy();
  const pathname = decodeURIComponent(
    new URL(request.url, "http://localhost").pathname,
  );
  let file = join(dist, pathname);
  try {
    assert(file.startsWith(dist));
    if ((await stat(file)).isDirectory()) file = join(file, "index.html");
    const body = await readFile(file);
    response.setHeader(
      "content-type",
      types[extname(file)] ?? "application/octet-stream",
    );
    response.end(body);
  } catch {
    response.statusCode = 404;
    response.end("Not found");
  }
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const { port } = server.address();
assert(port > 5000, "the server listens above port 5000");
const origin = `http://127.0.0.1:${port}`;

// Where the page remembers that a visitor turned the offer down.
const STORAGE_KEY = "p2party.install-offer.v1";
const TITLE = "Install the p2party.com app";

const report = {};
const browsers = [];
const launch = async (type) => {
  const browser = await type.launch();
  browsers.push(browser);
  return browser;
};

/** A page of the website for a visitor on `device`, newly installed. */
async function visit(browser, device) {
  const context = await browser.newContext(device);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(origin + "/");
  return { context, page, errors };
}

const bannerOf = (page) =>
  page.getByRole("complementary", { name: TITLE, exact: true });

// Chrome sends one `beforeinstallprompt` per page load. The stand-in cancels
// like Chrome's would, and says what its prompt was told, and what the
// visitor then chose.
const sendInstallPrompt = (page, outcome = "accepted") =>
  page.evaluate((outcome) => {
    window.__prompts = 0;
    const event = new Event("beforeinstallprompt", { cancelable: true });
    Object.assign(event, {
      prompt: async () => {
        window.__prompts++;
      },
      userChoice: Promise.resolve({ outcome }),
    });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  }, outcome);

const remembered = (page) =>
  page.evaluate((key) => localStorage.getItem(key), STORAGE_KEY);

// Chrome's own dialog stores the time only after its choice comes back.
const rememberedSoon = (page) =>
  page.waitForFunction(
    (key) => /^\d{13,}$/u.test(localStorage.getItem(key) ?? ""),
    STORAGE_KEY,
  );

// A state that does not appear: leave time for the page to have shown it.
const quiet = (page) => page.waitForTimeout(500);

try {
  const chrome = await launch(chromium);
  const phone = devices["Pixel 7"];

  // Chrome on an Android phone: the page's own button runs Chrome's dialog.
  {
    const { context, page, errors } = await visit(chrome, phone);
    assert.equal(await bannerOf(page).count(), 0, "nothing before the event");
    assert.equal(
      await sendInstallPrompt(page),
      true,
      "the page cancels Chrome's own bar",
    );
    const banner = bannerOf(page);
    await banner.waitFor();
    assert.equal(await banner.getByRole("button").count(), 2);
    await banner.getByRole("button", { name: "Install", exact: true }).click();
    await banner.waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => window.__prompts), 1);
    assert.equal(await remembered(page), null, "installing needs no snooze");
    assert.deepEqual(errors, []);
    report.android = "Install runs Chrome's dialog";

    // Declining that dialog turns the offer down: it stays away after a
    // reload, which sends Chrome's event again.
    await page.reload();
    await sendInstallPrompt(page, "dismissed");
    await bannerOf(page)
      .getByRole("button", { name: "Install", exact: true })
      .click();
    await bannerOf(page).waitFor({ state: "detached" });
    await rememberedSoon(page);
    await page.reload();
    assert.equal(await sendInstallPrompt(page), true);
    await quiet(page);
    assert.equal(await bannerOf(page).count(), 0);
    report.declined = "the offer stays away after a reload";
    await context.close();
  }

  // The close button turns the offer down without opening Chrome's dialog.
  {
    const { context, page } = await visit(chrome, phone);
    await sendInstallPrompt(page);
    await bannerOf(page)
      .getByRole("button", { name: "Dismiss the install offer" })
      .click();
    await bannerOf(page).waitFor({ state: "detached" });
    assert.equal(await page.evaluate(() => window.__prompts), 0);
    await rememberedSoon(page);
    await page.reload();
    await sendInstallPrompt(page);
    await quiet(page);
    assert.equal(await bannerOf(page).count(), 0);
    report.dismissed = "the close button turns the offer down";
    await context.close();
  }

  // A desktop browser keeps its own install button, and its event.
  {
    const { context, page } = await visit(chrome, {});
    assert.equal(await sendInstallPrompt(page), false, "left to the browser");
    await quiet(page);
    assert.equal(await bannerOf(page).count(), 0);
    report.desktop = "no offer, and Chrome's event is left alone";
    await context.close();
  }

  // Safari on an iPhone has no install button, so the page shows the way.
  {
    const safari = await launch(webkit);
    const { context, page, errors } = await visit(safari, devices["iPhone 15"]);
    const banner = bannerOf(page);
    await banner.waitFor();
    assert.equal(
      await banner
        .getByRole("button", { name: "Install", exact: true })
        .count(),
      0,
    );
    await banner.getByRole("button", { name: "How to install" }).click();
    const steps = page.getByRole("dialog", { name: TITLE });
    // The dialog's own element has no box: its panel is fixed to the screen.
    await steps.waitFor({ state: "attached" });
    for (const step of ["Share", "Add to Home Screen", "Add"])
      await steps.getByText(step, { exact: true }).waitFor();
    await steps.getByRole("button", { name: "Close" }).click();
    await steps.waitFor({ state: "detached" });
    assert.equal(await banner.count(), 1, "closing the steps keeps the offer");
    assert.equal(await remembered(page), null);
    await banner
      .getByRole("button", { name: "Dismiss the install offer" })
      .click();
    await banner.waitFor({ state: "detached" });
    await page.reload();
    await quiet(page);
    assert.equal(await bannerOf(page).count(), 0);
    assert.deepEqual(errors, []);
    report.ios = "How to install opens the steps; dismissing is remembered";
    await context.close();
  }

  // The worker: it keeps nothing, and answers a page load only when the
  // network has gone.
  {
    const { context, page, errors } = await visit(chrome, {});
    await page.waitForFunction(
      async () =>
        (await navigator.serviceWorker.getRegistration())?.active?.state ===
        "activated",
      null,
      { timeout: 15000 },
    );
    const worker = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      return {
        scope: registration.scope,
        script: registration.active.scriptURL,
        caches: await caches.keys(),
      };
    });
    assert.deepEqual(worker, {
      scope: origin + "/",
      script: origin + "/sw.js",
      caches: [],
    });

    // A page the server answers with an error is passed on as it is.
    const missing = await page.goto(origin + "/no-such-page/");
    assert.equal(missing.status(), 404);
    assert.equal(await page.getByText("You’re offline").count(), 0);

    reachable = false;
    const offline = await page.goto(origin + "/protocol/");
    assert.equal(offline.status(), 503);
    assert.match(
      offline.headers()["content-security-policy"],
      /script-src 'sha256-[A-Za-z0-9+/]+=*'/u,
    );
    await page.getByRole("heading", { name: "You’re offline" }).waitFor();
    assert.equal(
      await page.locator("meta[name=robots]").getAttribute("content"),
      "noindex",
    );

    // Back online, the page's button loads the page it was asked for.
    reachable = true;
    await page.getByRole("button", { name: "Try again" }).click();
    await page.locator("#root").waitFor({ state: "attached" });
    assert.equal(await page.getByText("You’re offline").count(), 0);

    // The wallet is a separate app: the browser's own error, not the page.
    reachable = false;
    await assert.rejects(page.goto(origin + "/wallet/"), /net::ERR_/u);
    assert.deepEqual(errors, []);
    report.worker = "no cache; 503 page offline; the wallet is left alone";
    await context.close();
  }
} finally {
  reachable = true;
  await Promise.all(browsers.map((browser) => browser.close()));
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}
console.log(JSON.stringify(report, null, 2));
