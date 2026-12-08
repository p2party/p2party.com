import assert from "node:assert/strict";
import { chromium } from "playwright";
import { localStunService } from "./hosted-loopback.mjs";

const app = new URL(process.env.APP_URL);
const pair = JSON.parse(process.env.SPLIT_OPERATOR_CONFIG);
const stun = Number(process.env.BLIND_HOSTED_LOOPBACK_STUN_PORT);
assert(app.hostname === "127.0.0.1" && Number(app.port) > 5000 && stun > 5000);
assert.equal(pair.length, 2);
const mapped = new Map();
for (const operator of pair) {
  assert(
    Number.isInteger(operator.port) &&
      operator.port > 5000 &&
      operator.port < 65536,
  );
  for (const origin of [
    operator.origin,
    operator.store,
    operator.backupStore,
  ]) {
    assert(!mapped.has(origin));
    mapped.set(origin, operator);
  }
}
const browser = await chromium.launch({
  args: [
    "--allow-loopback-in-peer-connection",
    "--disable-features=WebRtcHideLocalIpsWithMdns",
  ],
});
const button = (page, name) => page.getByRole("button", { name, exact: true });
const auth = new Map(pair.map((p) => [p.origin, new Set()]));
const forbidden = [];
async function visitor(width) {
  const context = await browser.newContext({
    viewport: { width, height: 700 },
    ignoreHTTPSErrors: true,
    serviceWorkers: "block",
  });
  const calls = [];
  await context.addInitScript(localStunService, String(stun));
  await context.addInitScript(() => {
    window.__rtcBeforeConsent = 0;
    window.RTCPeerConnection = class extends window.RTCPeerConnection {
      constructor(...args) {
        super(...args);
        window.__rtcBeforeConsent++;
      }
    };
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: async (value) => {
          window.__copiedInvite = value;
        },
      },
    });
  });
  await context.routeWebSocket(/.*/, (ws) => {
    forbidden.push("websocket");
    ws.close();
  });
  await context.route(/^https?:/, async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (url.origin === app.origin) return route.continue();
    const op = mapped.get(url.origin);
    if (!op || url.origin === op.backupStore) {
      forbidden.push("unselected endpoint");
      return route.abort();
    }
    calls.push({
      operator: op.origin,
      path: url.pathname,
      at: performance.now(),
    });
    const headers = request.headers();
    if (headers.authorization) auth.get(op.origin).add(headers.authorization);
    let response;
    try {
      response = await route.fetch({
        url: "https://127.0.0.1:" + op.port + url.pathname + url.search,
        headers: { ...headers, host: url.host },
        maxRedirects: 0,
      });
      await route.fulfill({ response });
    } catch {
      await route.abort().catch(() => {});
    } finally {
      await response?.dispose().catch(() => {});
    }
  });
  return {
    context,
    calls,
    newPage: async () => {
      const page = await context.newPage();
      page.setDefaultTimeout(75000);
      return page;
    },
  };
}
async function disclosed(page, action) {
  for (const p of pair) {
    await page.getByText(p.name, { exact: true }).waitFor({ state: "visible" });
    await page
      .getByText(p.origin, { exact: true })
      .waitFor({ state: "visible" });
    if (p.store !== p.origin)
      await page
        .getByText(p.store, { exact: true })
        .waitFor({ state: "visible" });
  }
  for (const element of [
    ...pair.map((p) => page.getByText(p.name, { exact: true })),
    button(page, action),
  ]) {
    const visible = await element.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const viewport = window.visualViewport;
      return (
        box.top >= viewport.offsetTop &&
        box.bottom <= viewport.offsetTop + viewport.height &&
        box.left >= viewport.offsetLeft &&
        box.right <= viewport.offsetLeft + viewport.width
      );
    });
    assert(
      visible,
      "Both operator names and the action must fit before scrolling",
    );
  }
  assert.equal(await page.evaluate(() => window.__rtcBeforeConsent), 0);
}
async function received(page, message) {
  await page.getByRole("log").getByText(message).waitFor();
}
async function send(page, text) {
  await page.getByRole("textbox", { name: "Message", exact: true }).fill(text);
  await button(page, "Send message").click();
}
async function roster(page, count) {
  await page.waitForFunction(
    (count) =>
      document.querySelectorAll('ul[aria-label="Room members"] li').length ===
      count,
    count,
    { timeout: 75000 },
  );
}
try {
  const a = await visitor(390),
    b = await visitor(390);
  const host = await a.newPage(),
    guest = await b.newPage();
  // Introduction operators are an Advanced setting, chosen before Create.
  await host.goto(app.origin + "/rooms/");
  await button(host, "Open room menu").click();
  await button(host, "Settings").first().click();
  await host
    .locator("summary")
    .filter({ hasText: /^Advanced$/ })
    .click();
  for (const [i, p] of pair.entries()) {
    await host.locator('input[name="name' + i + '"]').fill(p.name);
    await host.locator('input[name="origin' + i + '"]').fill(p.origin);
  }
  assert.equal(a.calls.length, 0);
  await button(host, "Check and use both operators").click();
  await host
    .getByText("Both entries match. New rooms will use these operators.")
    .waitFor();
  assert(a.calls.every((c) => c.path === "/.well-known/p2party-server.json"));

  await host.goto(app.origin);
  const setupCalls = a.calls.length;
  await host.getByRole("link", { name: "Open rooms", exact: true }).click();
  await host.getByText("Connection privacy", { exact: true }).click();
  await disclosed(host, "Create room");
  assert.equal(a.calls.length, setupCalls);
  await button(host, "Create room").click();
  // Create opens the room's page, with its invitation on it.
  await host.waitForURL(app.origin + "/r/");
  await button(host, "Copy link").click();
  const link = await host.evaluate(() => window.__copiedInvite);
  assert.equal(new URL(link).pathname, "/r/");
  const target = app.origin + "/r/" + new URL(link).hash;
  await guest.goto(target);
  await button(guest, "Join").waitFor();
  await disclosed(guest, "Join");
  assert.equal(b.calls.length, 0);
  const start = performance.now();
  await button(guest, "Join").click();
  await roster(guest, 2);
  await send(guest, "Guest first delivery");
  await received(host, "Guest first delivery");
  const firstMs = Math.round(performance.now() - start);
  await send(host, "Host reply");
  await received(guest, "Host reply");
  for (const p of pair) {
    assert(
      b.calls.some(
        (c) => c.operator === p.origin && c.path === "/service/reserve",
      ),
    );
    for (const visits of [a.calls, b.calls]) {
      assert(
        visits.some(
          (c) => c.operator === p.origin && c.path === "/service/meet",
        ),
      );
      assert(
        visits.some(
          (c) =>
            c.operator === p.origin &&
            !c.path.startsWith("/service/") &&
            c.path !== "/.well-known/p2party-server.json",
        ),
      );
    }
  }
  assert(
    ![...auth.get(pair[0].origin)].some((secret) =>
      auth.get(pair[1].origin).has(secret),
    ),
  );
  const returning = await b.newPage();
  const again = performance.now();
  // A link made before the room page names the home page. It still joins.
  await returning.goto(app.origin + "/" + new URL(link).hash);
  await roster(returning, 3);
  await send(returning, "Returning guest delivery");
  await received(host, "Returning guest delivery");
  const returningMs = Math.round(performance.now() - again);

  const edited = await b.newPage();
  const hash = new URL(link).hash,
    dot = hash.indexOf(".");
  const fields = JSON.parse(
    Buffer.from(hash.slice(dot + 1), "base64url").toString("utf8"),
  );
  fields[6][1][0] = "Changed operator";
  const requests = [];
  edited.on("request", (r) => {
    if (mapped.has(new URL(r.url()).origin))
      requests.push(new URL(r.url()).pathname);
  });
  await edited.goto(
    app.origin +
      "/r/" +
      hash.slice(0, dot + 1) +
      Buffer.from(JSON.stringify(fields)).toString("base64url"),
  );
  await button(edited, "Join").waitFor();
  await edited.getByText("Changed operator", { exact: true }).waitFor();
  // Other admitted tabs may poll at this point. Only this page must be quiet.
  assert.equal(requests.length, 0);
  await button(edited, "Join").click();
  await edited.getByText(/signed directory entry did not confirm/).waitFor();
  assert(
    requests.length > 0 &&
      requests.every((p) => p === "/.well-known/p2party-server.json"),
  );
  assert.deepEqual(forbidden, []);
  console.log(
    JSON.stringify({
      browser: browser.version(),
      firstJoinTaps: 1,
      returningJoinTaps: 0,
      firstGuestToHostMs: firstMs,
      returningGuestToHostMs: returningMs,
      preconsentRequests: 0,
      operators: 2,
      deliveryBothWays: true,
      distinctCredentials: true,
      changedNameStopped: true,
      unselectedRequests: forbidden.length,
    }),
  );
} finally {
  await browser.close();
}
