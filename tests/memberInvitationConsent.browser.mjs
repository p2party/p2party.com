// Build the site, then run: bun --no-env-file tests/memberInvitationConsent.browser.mjs
import assert from "node:assert/strict";
import { resolve, sep } from "node:path";
import { chromium } from "playwright";
// The room as the site configures it, with this build's hosted stores.
import "../src/lib/roomEnvironment.ts";
import {
  newGroupEntry,
  groupEntryLink,
  hostedStores,
  GROUP_HANDOFF_KEY,
} from "p2party/room";
import { SERVER_NOTICE_KEY } from "../src/lib/serverNotice.ts";

const dist = resolve("dist");
const consentModule = await Bun.build({
  entrypoints: ["src/lib/serverNotice.ts"],
  target: "browser",
});
assert(
  consentModule.success,
  "Build the consent storage module for the two-tab check",
);
assert(
  await Bun.file(resolve(dist, "index.html")).exists(),
  "Build the website first",
);
const site = Bun.serve({
  hostname: "127.0.0.1",
  port: 58487,
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname === "/consent-fixture.mjs")
      return new Response(consentModule.outputs[0], {
        headers: { "Content-Type": "text/javascript" },
      });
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
      // The site's own files are fetched on every visit, by design; only
      // another server would learn of the invitation.
      if (url.origin === location.origin) return fetchResource(input, init);
      window.fixture.fetches++;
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
  // The card says who sees what before anything is asked of a server.
  await page
    .getByText(/p2party’s server sees your IP/u)
    .first()
    .waitFor();
  assert.deepEqual(await page.evaluate(() => window.fixture), {
    fetches: 0,
    peerConnections: 0,
    bookings: 0,
  });
  await join.click();
  await page.waitForFunction(() => window.fixture.bookings === 1);
  const noContactUntilJoin = async (target) => {
    await page.goto("about:blank");
    await page.goto(target);
    await page.waitForFunction(
      () =>
        window.fixture.bookings > 0 ||
        [...document.querySelectorAll("button")].some(
          (b) => b.textContent.trim() === "Join",
        ),
    );
    assert.deepEqual(await page.evaluate(() => window.fixture), {
      fetches: 0,
      peerConnections: 0,
      bookings: 0,
    });
    await join.waitFor();
  };
  // This profile approved the introduction servers on the preceding tap, but
  // its rejected reservation never installed a membership certificate.
  const different = newGroupEntry("b".repeat(32), "d".repeat(64), true);
  await noContactUntilJoin(
    origin + "/" + new URL(groupEntryLink(different)).hash,
  );
  await noContactUntilJoin(url);

  card.service = {
    kind: "custom",
    origins: [hostedStores()[0], "https://second.invalid"],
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
  // Two real same-origin tabs race their first admission, then one forgets
  // the identity while the other still has a pending admission.
  const other = await context.newPage();
  await Promise.all([
    page.goto(origin + "/robots.txt"),
    other.goto(origin + "/robots.txt"),
  ]);
  await page.evaluate(() => localStorage.clear());
  const tabs = [page, other];
  for (const tab of tabs)
    await tab.evaluate(async () => {
      window.consentFixture = await import("/consent-fixture.mjs");
    });
  const generations = await Promise.all(
    tabs.map((tab) =>
      tab.evaluate(() => window.consentFixture.startInvitationGeneration()),
    ),
  );
  assert.equal(generations[0], generations[1]);
  const anchors = ["3".repeat(128), "4".repeat(128)];
  const digests = await Promise.all(
    tabs.map((tab, i) =>
      tab.evaluate(
        async ([generation, anchor]) => {
          const c = window.consentFixture;
          const digest = await c.invitationDigest(anchor);
          c.rememberJoinedInvitation(digest, anchor, generation);
          return digest;
        },
        [generations[i], anchors[i]],
      ),
    ),
  );
  for (const tab of tabs)
    assert.deepEqual(
      await tab.evaluate(
        ({ digests, anchors }) =>
          digests.map((digest, i) =>
            window.consentFixture.invitationConsent(digest, anchors[i]),
          ),
        { digests, anchors },
      ),
      ["accepted", "accepted"],
    );
  await other.evaluate(() => {
    window.consentFixture.acceptServerTerms("https://operator.test");
    window.consentFixture.forgetJoinedInvitations(() => localStorage);
  });
  await other.evaluate(() => window.consentFixture.startInvitationGeneration());
  assert.deepEqual(
    await page.evaluate(
      ([digest, anchor, revoked]) => {
        const c = window.consentFixture;
        c.rememberJoinedInvitation(digest, anchor, revoked);
        return [
          c.hasServerConsent("https://operator.test"),
          c.invitationConsent(digest, anchor),
        ];
      },
      [digests[0], anchors[0], generations[0]],
    ),
    [true, "no history"],
  );
  console.log(
    "Chromium",
    browser.version(),
    "passed first visit, different room with known servers, failed admission retry, changed server, unapproved reload, simultaneous tabs and cross-tab identity purge on loopback.",
  );
} finally {
  await browser?.close();
  site.stop(true);
}
