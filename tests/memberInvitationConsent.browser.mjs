// Build the site, then run: bun --no-env-file tests/memberInvitationConsent.browser.mjs
import assert from "node:assert/strict";
import { resolve, sep } from "node:path";
import { chromium } from "playwright";
import { newGroupEntry, groupEntryLink } from "../src/lib/groupIntroduction.ts";
import { hostedStores } from "../src/lib/hostedBlindChat.ts";
import { GROUP_HANDOFF_KEY } from "../src/lib/privateGroupInviteRoute.ts";
import { SERVER_NOTICE_KEY } from "../src/lib/serverNotice.ts";

const dist = resolve("dist");
assert(
  await Bun.file(resolve(dist, "index.html")).exists(),
  "Build the website first",
);
const site = Bun.serve({
  hostname: "127.0.0.1",
  port: 58487,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    const path = resolve(
      dist,
      "." + pathname + (pathname.endsWith("/") ? "index.html" : ""),
    );
    if (!path.startsWith(dist + sep))
      return new Response(null, { status: 404 });
    const file = Bun.file(path);
    return (await file.exists())
      ? new Response(file)
      : new Response(null, { status: 404 });
  },
});
let browser;
try {
  const origin = site.url.origin;
  browser = await chromium.launch({
    args: [
      "--disable-background-networking",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    ],
  });
  const context = await browser.newContext({ serviceWorkers: "block" });
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
  await context.routeWebSocket(/.*/, (ws) => ws.close());
  await context.addInitScript(() => {
    window.fixture = { fetches: 0, peerConnections: 0, bookings: 0 };
    const fetchResource = window.fetch;
    window.fetch = (input, init) => {
      const url = new URL(
        input instanceof Request ? input.url : input,
        location.href,
      );
      window.fixture.fetches++;
      if (url.origin === location.origin) return fetchResource(input, init);
      if (url.pathname === "/service/reserve") window.fixture.bookings++;
      return Promise.resolve(
        Response.json({ error: "Local test ended" }, { status: 401 }),
      );
    };
    window.RTCPeerConnection = class extends RTCPeerConnection {
      constructor(config) {
        super({ ...config, iceServers: [], iceTransportPolicy: "relay" });
        window.fixture.peerConnections++;
      }
    };
  });
  const card = newGroupEntry("a".repeat(32), "c".repeat(64), true);
  const url = origin + "/" + new URL(groupEntryLink(card)).hash;
  const page = await context.newPage();
  const join = page.getByRole("button", { name: "Join", exact: true });
  await page.goto(url);
  await join.waitFor();
  for (const store of hostedStores)
    await page.getByText(new URL(store).host, { exact: true }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.fixture), {
    fetches: 0,
    peerConnections: 0,
    bookings: 0,
  });
  await join.click();
  await page.waitForFunction(() => window.fixture.bookings === 1);
  await page.goto("about:blank");
  await page.goto(url);
  await page.waitForFunction(() => window.fixture.bookings === 1);
  assert.equal(await join.count(), 0);

  card.service = {
    kind: "custom",
    origins: [hostedStores[0], "https://second.invalid"],
    windowMs: 500,
  };
  await page.goto("about:blank");
  await page.goto(origin + "/" + new URL(groupEntryLink(card)).hash);
  await join.waitFor();
  await page.getByText("second.invalid", { exact: true }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.fixture), {
    fetches: 0,
    peerConnections: 0,
    bookings: 0,
  });
  await page.goto(origin);
  await page.evaluate(
    ([consent, handoff]) => {
      localStorage.removeItem(consent);
      sessionStorage.setItem(
        handoff,
        JSON.stringify({
          path: "/",
          key: "a".repeat(64),
          claim: "local-fixture",
          expires: Date.now() + 60000,
          state: {},
          discovery: "blind",
          recovery: true,
          lookup: true,
          inviterOnly: false,
          namedRoom: false,
        }),
      );
    },
    [SERVER_NOTICE_KEY, GROUP_HANDOFF_KEY],
  );
  await page.reload();
  await join.waitFor();
  assert.deepEqual(await page.evaluate(() => window.fixture), {
    fetches: 0,
    peerConnections: 0,
    bookings: 0,
  });
  console.log(
    "Chromium",
    browser.version(),
    "passed first visit, returning visit, changed introduction server and unapproved reload on loopback.",
  );
} finally {
  await browser?.close();
  site.stop(true);
}
