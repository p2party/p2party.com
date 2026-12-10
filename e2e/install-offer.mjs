// The install offer and the service worker, in the browsers that matter for
// them: Chrome on an Android phone, Safari on an iPhone, and Chrome on a
// desktop. Chrome sends `beforeinstallprompt` only to a profile that can
// install an app, which a test context is not, so the Chrome scenarios send
// the page one of their own. The worker's scenarios run against the build's
// own stamped dist/sw.js, so they cover whatever that build lists. The offer
// and the pages it sits on are also checked for the palette: white or black.
//
// Serves dist/ from a loopback port of its own, so that it can cut the
// network, and never contacts production.
//
//   npm run build && node e2e/install-offer.mjs
//
// Needs Chromium and WebKit: `npx playwright install chromium webkit`.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { readFile, stat } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { chromium, devices, webkit } from "playwright";
import { stampedPrecache } from "../scripts/serviceWorkerManifest.mjs";
import { strayGreys } from "./surfaces.mjs";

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
// that has gone away. While it is true and `stalled` is too, it accepts them
// and says nothing, as a host that is too slow would. `workerOverride` is a
// later build's worker, which a visitor receives the next time the browser
// asks for /sw.js.
let reachable = true;
let stalled = false;
let workerOverride = null;
const server = createServer(async (request, response) => {
  if (!reachable) return request.socket.destroy();
  if (stalled) return;
  const pathname = decodeURIComponent(
    new URL(request.url, "http://localhost").pathname,
  );
  if (pathname === "/sw.js" && workerOverride) {
    response.setHeader("content-type", types[".js"]);
    return response.end(workerOverride);
  }
  let file = join(dist, pathname);
  try {
    assert(file.startsWith(dist));
    if ((await stat(file)).isDirectory()) file = join(file, "index.html");
    let body = await readFile(file);
    response.setHeader(
      "content-type",
      types[extname(file)] ?? "application/octet-stream",
    );
    // As the uploader serves it: the bytes are gzip's and the browser decodes
    // them, so what a copy holds is the decoded wasm that the page's integrity
    // hash is of.
    if (file.endsWith(".wasm")) {
      body = gzipSync(body);
      response.setHeader("content-encoding", "gzip");
    }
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

// Playwright's waitForFunction treats a promise as an answer whatever it
// resolves to, so a check that has to wait for the browser asks again here.
const until = async (check, what, timeout = 20000) => {
  const deadline = Date.now() + timeout;
  for (;;) {
    const found = await check();
    if (found) return found;
    assert(Date.now() < deadline, `timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
};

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

  // The offer and the page under it are the same white, or the same black,
  // as the pages of the site and the sidebars of its rooms.
  {
    const strays = [];
    const scan = async (page, view) => {
      for (const scheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme: scheme });
        strays.push(...(await strayGreys(page, `${scheme} ${view}`)));
      }
    };
    const { context, page } = await visit(chrome, phone);
    await sendInstallPrompt(page);
    await bannerOf(page).waitFor();
    await scan(page, "Android home page with the offer");
    for (const path of [
      "/protocol/",
      "/explorer/",
      "/privacy-policy/",
      "/blog/",
    ]) {
      await page.goto(origin + path);
      await quiet(page);
      await scan(page, path);
    }
    await context.close();

    const safari = await launch(webkit);
    const ios = await visit(safari, devices["iPhone 15"]);
    await bannerOf(ios.page).waitFor();
    await scan(ios.page, "iPhone home page with the offer");
    await ios.context.close();
    assert.deepEqual(strays, [], "every surface is white or black");
    report.palette =
      "the offer, the pages and their surfaces are white or black";
  }

  // The worker: it keeps what this build lists, and answers a page load from
  // those copies only when the network has gone or does not answer.
  {
    const original = await readFile(join(dist, "sw.js"), "utf8");
    const precache = stampedPrecache(original);
    const cacheOf = (version) => `p2party-app-${version}`;
    const { context, page, errors } = await visit(chrome, {});
    const failed = [];
    page.on("requestfailed", (request) =>
      failed.push(new URL(request.url()).pathname),
    );
    await until(
      () =>
        page.evaluate(
          async () =>
            (await navigator.serviceWorker.getRegistration())?.active?.state ===
            "activated",
        ),
      "the worker to activate",
    );
    const worker = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      return {
        scope: registration.scope,
        script: registration.active.scriptURL,
      };
    });
    assert.deepEqual(worker, {
      scope: origin + "/",
      script: origin + "/sw.js",
    });

    // What the worker has kept, by the paths of its copies.
    const keptPaths = (version) =>
      page.evaluate(async (name) => {
        if (!(await caches.has(name))) return null;
        return (await (await caches.open(name)).keys()).map((request) => {
          const { pathname, search, hash } = new URL(request.url);
          return pathname + search + hash;
        });
      }, cacheOf(version));
    // The files the build listed as needed are kept before the worker takes
    // over, the others a little after.
    const keptAll = (version) =>
      until(
        () =>
          page.evaluate(
            async ({ name, paths }) => {
              if (!(await caches.has(name))) return false;
              const cache = await caches.open(name);
              for (const path of paths)
                if (!(await cache.match(path))) return false;
              return true;
            },
            {
              name: cacheOf(version),
              paths: [...precache.core, ...precache.more],
            },
          ),
        `the copies of ${version}`,
      );
    await keptAll(precache.version);
    assert.deepEqual(await page.evaluate(() => caches.keys()), [
      cacheOf(precache.version),
    ]);
    const held = await keptPaths(precache.version);
    assert(
      held.every((path) => !/[?#]/u.test(path)),
      "copies are filed under a path alone",
    );
    for (const path of ["/", "/r/"])
      assert(held.includes(path), `${path} is kept`);
    assert(
      held.every((path) => !path.startsWith("/wallet/")),
      "nothing of the wallet is kept",
    );

    // A page the server answers with an error is passed on as it is, and
    // not kept.
    const missing = await page.goto(origin + "/no-such-page/");
    assert.equal(missing.status(), 404);
    assert.equal(await page.getByText("You’re offline").count(), 0);
    assert(!(await keptPaths(precache.version)).includes("/no-such-page/"));

    // A room opens from the copies when the network has gone, whatever
    // follows the address, and its wasm still passes the integrity hash the
    // page asks for.
    const wasmPath = precache.core.find((path) => path.endsWith(".wasm"));
    const wasm = await readFile(join(dist, wasmPath));
    const integrity =
      "sha384-" + createHash("sha384").update(wasm).digest("base64");
    const opensRoom = async (hash) => {
      const room = await page.goto(origin + "/r/" + hash);
      assert.equal(room.status(), 200);
      assert(room.fromServiceWorker(), "the worker answered the page");
      await page.waitForFunction(
        () => (document.getElementById("root")?.children.length ?? 0) > 0,
        null,
        { timeout: 15000 },
      );
      const size = await page.evaluate(
        async ({ path, integrity }) =>
          (await (await fetch(path, { integrity })).arrayBuffer()).byteLength,
        { path: wasmPath, integrity },
      );
      assert.equal(size, wasm.length, "the kept wasm is the decoded wasm");
    };
    reachable = false;
    await opensRoom("#a-room-address");
    report.offlineRoom = "/r/ opens from the copies, wasm integrity holds";

    // A host that does not answer is waited on for four seconds, no more.
    reachable = true;
    stalled = true;
    const started = Date.now();
    const slow = await page.goto(origin + "/r/", {
      waitUntil: "domcontentloaded",
    });
    const waited = Date.now() - started;
    stalled = false;
    assert.equal(slow.status(), 200);
    assert(slow.fromServiceWorker());
    assert(waited >= 3500 && waited < 9000, `waited ${String(waited)} ms`);
    report.stalledHost = `the copy opened after ${String(Math.round(waited / 100) / 10)} s`;

    // A later build is a new version: its worker is the same file with
    // another stamp. It keeps its own copies and clears those of the build
    // before it, with no list for anybody to have updated.
    reachable = true;
    const later = "0123456789abcdef";
    assert.notEqual(precache.version, later);
    workerOverride = original.replace(precache.version, later);
    assert.notEqual(workerOverride, original);
    await page.evaluate(async () =>
      (await navigator.serviceWorker.getRegistration()).update(),
    );
    await until(
      () =>
        page.evaluate(async (name) => {
          const names = await caches.keys();
          return names.length === 1 && names[0] === name;
        }, cacheOf(later)),
      "the earlier version's copies to be cleared",
    );
    await keptAll(later);
    reachable = false;
    await opensRoom("");
    reachable = true;
    workerOverride = null;
    report.nextBuild = "the new version's copies replace the old version's";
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
    report.worker =
      "keeps its build's pages and files; 503 page offline for a page never kept; the wallet is left alone";
    await context.close();
  }
} finally {
  reachable = true;
  stalled = false;
  workerOverride = null;
  await Promise.all(browsers.map((browser) => browser.close()));
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
}
console.log(JSON.stringify(report, null, 2));
