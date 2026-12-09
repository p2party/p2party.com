// Run against the built local preview. Never connects a room or contacts production.
import pilot from "../vendor/rendezvous-pilot.json" with { type: "json" };
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright";
import {
  ROUTES,
  PRIVATE_ROUTES,
  WALLET_ROUTE,
  servedPath,
} from "../scripts/siteRoutes.mjs";

const app = new URL(process.env.APP_URL ?? "http://127.0.0.1:5840");
assert(["127.0.0.1", "localhost", "[::1]"].includes(app.hostname));
const manifest = JSON.parse(
  await readFile(
    new URL("../src/content/blog/index.json", import.meta.url),
    "utf8",
  ),
);
const policy =
  "default-src 'self'; base-uri 'none'; object-src 'none'; form-action 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' data: blob:; connect-src 'self' https: wss:; worker-src 'self' blob:; manifest-src 'self'; frame-ancestors 'none'";
// The Markdown guides; each lists its sections under "On this page".
const guides = [
  "/protocol/",
  "/roadmap/",
  "/whitepaper/",
  "/developers/",
  "/security/",
  "/self-hosting/",
  "/about/",
  "/changelog/",
  "/token/",
];
const routes = [
  ...new Set(
    [...ROUTES, ...PRIVATE_ROUTES.map((route) => route.path), WALLET_ROUTE].map(
      servedPath,
    ),
  ),
];
const HEALTH = new Map([
  [
    "https://signaling.p2party.com/health",
    '{"status":"ok","protocolVersion":5,"version":"0.3.0","serverId":"fixture"}',
  ],
  [
    "https://signaling.p2party.com/rpc/health",
    '{"status":"ok","rpcChainId":"0x50325054","height":"0x3"}',
  ],
]);
let healthAnswers = true;
const report = {
  started: new Date().toISOString(),
  healthRequests: [],
  app: app.origin,
  policy,
  routes: [],
  errors: [],
  violations: [],
  unexpectedRequests: [],
};
const browser = await chromium.launch({ headless: true });
// The site's worker would answer a later page load itself, past the route
// below that adds the policy, and the check would pass without one.
const context = await browser.newContext({ serviceWorkers: "block" });
try {
  await context.routeWebSocket("**/*", (socket) => {
    report.unexpectedRequests.push(socket.url());
    socket.close();
  });
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    // The changelog's status line asks the two health endpoints. They are
    // answered here, never by production; the CORS header is present only
    // where the real service sends it.
    if (HEALTH.has(url.href)) {
      report.healthRequests.push(url.href);
      if (!healthAnswers) return route.abort();
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: url.pathname.startsWith("/rpc/")
          ? { "access-control-allow-origin": "*" }
          : {},
        body: HEALTH.get(url.href),
      });
    }
    if (
      (url.href === "https://signaling.p2party.com/rpc" ||
        pilot.stores.some((origin) => url.href === origin + "/rpc")) &&
      route.request().method() === "POST"
    ) {
      const request = route.request().postDataJSON();
      const answer = ({ id, method }) => ({
        jsonrpc: "2.0",
        id,
        result:
          method === "eth_chainId"
            ? "0x50325054"
            : method === "demos_getHead"
              ? {
                  chainId:
                    "0x09a0ffa8e6af6aeb11d26671c6c76648965d60509cc3b7a1a4b454b6ec73c760",
                  height: "0x0",
                }
              : null,
      });
      return route.fulfill({
        json: Array.isArray(request) ? request.map(answer) : answer(request),
        headers: { "access-control-allow-origin": "*" },
      });
    }
    if (url.origin !== app.origin) {
      report.unexpectedRequests.push(url.origin + url.pathname);
      await route.abort();
      return;
    }
    const response = await route.fetch();
    await route.fulfill({
      response,
      headers: { ...response.headers(), "content-security-policy": policy },
    });
  });
  await context.addInitScript(() => {
    window.__cspViolations = [];
    document.addEventListener("securitypolicyviolation", (event) => {
      window.__cspViolations.push({
        directive: event.effectiveDirective,
        blocked: event.blockedURI,
      });
    });
  });
  for (const pathname of routes) {
    const page = await context.newPage();
    page.on("pageerror", (error) =>
      report.errors.push({ path: pathname, message: error.message }),
    );
    const fragment =
      pathname === "/r/" ? "#v5." + randomBytes(32).toString("base64url") : "";
    const response = await page.goto(new URL(pathname + fragment, app).href, {
      waitUntil: "networkidle",
    });
    assert.equal(response.status(), 200, pathname);
    const scripts = await page
      .locator(
        "script:not([src]):not([type='application/ld+json']):not([type='application/json']#p2party-route-chunks)",
      )
      .allTextContents();
    assert(
      scripts.every((text) => !text.trim()),
      `${pathname} contains executable inline scripts`,
    );
    if (pathname !== "/rooms/" && pathname !== "/r/") {
      const header = page.getByRole("navigation", {
        name: "Site navigation",
        exact: true,
      });
      assert.equal(
        await header.getByRole("link", { name: "Rooms" }).count(),
        1,
        pathname,
      );
      for (const width of [320, 375, 1280]) {
        await page.setViewportSize({ width, height: 840 });
        assert(
          await page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
          pathname + " overflows at " + width,
        );
      }
      if (pathname === "/wallet/") {
        assert.equal(await page.locator("#root").count(), 0);
        assert(
          await header
            .getByRole("button", { name: "Account", exact: true })
            .isVisible(),
        );
        for (const action of ["Create a wallet", "Restore a wallet"])
          assert(
            await page
              .getByText(action, { exact: true })
              .filter({ visible: true })
              .first()
              .isVisible(),
          );
      }
      if (["/protocol/", "/roadmap/"].includes(pathname)) {
        const current = header.locator('a[aria-current="page"]');
        assert.equal(await current.getAttribute("href"), pathname);
      }
      if (pathname === "/whitepaper/") {
        // The testnet pages sit in the footer, not the navbar.
        const current = page
          .getByRole("navigation", { name: "More from p2party", exact: true })
          .locator('a[aria-current="page"]');
        assert.equal(await current.getAttribute("href"), pathname);
        assert.equal(await header.locator('a[href="/whitepaper/"]').count(), 0);
      }
      if (guides.includes(pathname)) {
        const sections = page.getByRole("navigation", {
          name: "On this page",
          exact: true,
        });
        for (const href of await sections
          .getByRole("link")
          .evaluateAll((links) => links.map((link) => link.hash))) {
          // By attribute: an id may start with a digit, which a CSS id
          // selector cannot express.
          assert.equal(
            await page.locator(`[id="${href.slice(1)}"]`).count(),
            1,
            pathname + " " + href,
          );
        }
      }
    }
    if (pathname === "/changelog/") {
      // The status is announced politely and states only what it read. The
      // harness's answers are readable whatever their headers, so here the
      // signaling half reads its protocol version.
      const status = page.getByRole("status").first();
      assert.equal(await status.getAttribute("aria-live"), "polite");
      const settled = () =>
        page.waitForFunction(
          () =>
            !document
              .querySelector("[role=status]")
              .textContent.includes("With JavaScript on"),
        );
      await settled();
      assert.equal(
        (await status.innerText()).replace(/\s+/gu, " ").trim(),
        "Service status. Signaling service: reachable, speaking signaling protocol 5. Testnet validator: reachable, at ledger height 3.",
      );
      healthAnswers = false;
      await page.reload({ waitUntil: "networkidle" });
      await settled();
      assert.equal(
        (await status.innerText()).replace(/\s+/gu, " ").trim(),
        "Service status. Signaling service: this page cannot check it. Testnet validator: not reachable from your browser.",
      );
      healthAnswers = true;
    }
    if (pathname === "/r/") {
      // A words-and-PIN room's link: the room page says it is retired, and
      // nothing is contacted.
      await page
        .getByRole("heading", {
          name: "This room uses an older format",
        })
        .waitFor();
    }
    if (pathname === "/") {
      // Check that visitors can open a room and see what its protocols do
      // on the first screen, with the discovery experiment identified as such.
      for (const [width, height] of [
        [320, 700],
        [390, 844],
        [1280, 800],
      ]) {
        await page.setViewportSize({ width, height });
        await page.evaluate(() => window.scrollTo(0, 0));
        for (const target of [
          page.getByRole("link", { name: "Open rooms", exact: true }),
          page.getByRole("link", { name: "Your identity", exact: true }),
        ]) {
          const box = await target.first().boundingBox();
          assert(
            box && box.y >= 0 && box.y + box.height <= height,
            `/ at ${width}x${height}: ${String(target)} is below the fold`,
          );
        }
      }
      const navbar = page.getByRole("navigation", {
        name: "Site navigation",
        exact: true,
      });
      const footer = page.getByRole("navigation", {
        name: "More from p2party",
        exact: true,
      });
      for (const [where, label, path, heading] of [
        [navbar, "Protocol", "/protocol/", "Protocol"],
        [navbar, "Roadmap", "/roadmap/", "Roadmap"],
        [footer, "Whitepaper", "/whitepaper/", "P2PARTY whitepaper"],
        [footer, "Explorer", "/explorer/", "Ledger explorer"],
      ]) {
        await where.getByRole("link", { name: label, exact: true }).click();
        await page.waitForURL(new URL(path, app).href);
        await page
          .getByRole("heading", { level: 1, name: heading, exact: true })
          .waitFor();
        await page.goBack();
        await page.waitForURL(new URL("/", app).href);
      }
      await navbar.getByRole("link", { name: "Blog", exact: true }).click();
      await page.waitForURL(new URL("/blog/", app).href);
      await page
        .getByRole("heading", {
          level: 1,
          name: "Field notes",
          exact: true,
        })
        .waitFor();
      const article = manifest.posts[0];
      await page
        .getByRole("link", { name: article.title, exact: true })
        .click();
      await page.waitForURL(new URL(article.href + "/", app).href);
      await page
        .getByRole("heading", { level: 1, name: article.title, exact: true })
        .waitFor();
    }
    await page.waitForTimeout(100);
    report.violations.push(
      ...(await page.evaluate(() => window.__cspViolations)).map((value) => ({
        path: pathname,
        ...value,
      })),
    );
    report.routes.push({ path: pathname, status: response.status() });
    await page.close();
  }
  assert.equal(report.errors.length, 0, "uncaught hydration errors");
  assert.equal(report.violations.length, 0, "CSP violations");
  assert.equal(
    report.unexpectedRequests.length,
    0,
    "unexpected external requests",
  );
  report.passed = true;
} catch (error) {
  report.passed = false;
  report.failure = error.message;
  process.exitCode = 1;
} finally {
  await context.close();
  await browser.close();
  report.finished = new Date().toISOString();
  const out = new URL("../logs/csp-hydration/", import.meta.url);
  await mkdir(out, { recursive: true });
  await writeFile(
    new URL("result.json", out),
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log(JSON.stringify(report, null, 2));
}
