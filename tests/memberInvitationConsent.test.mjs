// What a room asks before it contacts a server, in Chromium against the site
// built from the working tree (support/site.ts): a room link, a different
// room with known servers, a failed admission, a changed server, a reload of
// each kind the room page keeps, and a purge in one of two tabs. The pages
// talk to no server: every fetch beyond the site answers 401 and every
// WebSocket closes, and each page counts what it asked for.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { resolve, sep } from "node:path";
import { chromium } from "playwright";
import {
  newGroupEntry,
  groupEntryLink,
  hostedStores,
  GROUP_HANDOFF_KEY,
} from "@p2party/rooms";
import { SERVER_NOTICE_KEY } from "../src/lib/serverNotice.ts";
import { builtSite } from "./support/site.ts";
import { scanInviteQr } from "../e2e/private-group-browser.mjs";

const site = builtSite();
const dist = site.dist;
/** What a page counts when it asked nothing of anyone. */
const QUIET = { fetches: 0, peerConnections: 0, bookings: 0, sockets: 0 };
const BROWSER_MS = 60_000;
const CLEARED = /^Room permissions were cleared\. /u;

let server, browser, context, origin;
beforeAll(async () => {
  const consentPage = await Bun.build({
    entrypoints: [resolve(import.meta.dir, "support/consentPage.ts")],
    target: "browser",
  });
  if (!consentPage.success)
    throw new AggregateError(consentPage.logs, "consentPage.ts did not build");
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 58487,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/consent-fixture.mjs")
        return new Response(consentPage.outputs[0], {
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
  origin = server.url.origin;
  browser = await chromium.launch({
    args: [
      "--disable-background-networking",
      "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    ],
  });
  context = await browser.newContext({ serviceWorkers: "block" });
  await context.route("**/*", (route) =>
    new URL(route.request().url()).origin === origin
      ? route.continue()
      : route.abort(),
  );
  await context.routeWebSocket(/.*/, (ws) => ws.close());
  await context.addInitScript(() => {
    window.fixture = {
      fetches: 0,
      peerConnections: 0,
      bookings: 0,
      sockets: 0,
    };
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
    window.WebSocket = class extends WebSocket {
      constructor(...args) {
        window.fixture.sockets++;
        super(...args);
      }
    };
  });
});
afterAll(async () => {
  await browser?.close();
  server?.stop(true);
  site.remove();
});

const contacts = (page) => page.evaluate(() => window.fixture);
const joinButton = (page) =>
  page.getByRole("button", { name: "Join", exact: true });
const roomLink = (card) => origin + "/" + new URL(groupEntryLink(card)).hash;
const card = newGroupEntry("a".repeat(32), "c".repeat(64), true);

test(
  "a phone-width room QR opens the same invitation without contacting servers until Join",
  async () => {
    const host = await context.newPage();
    const guest = await context.newPage();
    try {
      await host.setViewportSize({ width: 320, height: 640 });
      await host.goto(origin + "/r/");
      await host
        .getByRole("button", { name: "Create room", exact: true })
        .click();
      await host
        .getByRole("button", { name: "Show QR code", exact: true })
        .click();
      const scanned = new URL(
        await scanInviteQr(host, "QR code for the room link"),
      );
      expect(scanned.href.length).toBeLessThan(500);
      expect(scanned.hash.startsWith("#invite=1.")).toBe(true);
      expect(scanned.hash === new URL(host.url()).hash).toBe(true);
      await guest.goto(origin + scanned.pathname + scanned.hash);
      await joinButton(guest).waitFor();
      expect(await contacts(guest)).toEqual(QUIET);
    } finally {
      await Promise.all([host.close(), guest.close()]);
    }
  },
  BROWSER_MS,
);

test(
  "Close invitations revokes an active link and PIN together and lets the host make a new link",
  async () => {
    const host = await context.newPage();
    const button = (name) => host.getByRole("button", { name, exact: true });
    const words = host.locator("details.room-words summary");
    try {
      await host.goto(origin + "/r/");
      await button("Create room").click();
      await button("Copy link").waitFor();
      await words.filter({ hasText: "On" }).waitFor();
      await host.waitForFunction(() => location.hash.startsWith("#invite="));
      const before = host.url();
      await button("Close invitations").click();
      await button("Create a new link").waitFor();
      await host.waitForFunction(() => location.hash.startsWith("#room="));
      await words.filter({ hasText: "Off" }).waitFor();
      expect(await button("Copy link").count()).toBe(0);
      expect(await button("Close invitations").count()).toBe(0);
      expect(await button("Leave room").isVisible()).toBe(true);
      await button("Create a new link").click();
      await button("Copy link").waitFor();
      await host.waitForFunction(() => location.hash.startsWith("#invite="));
      expect(host.url() !== before).toBe(true);
      await words.filter({ hasText: "Off" }).waitFor();
    } finally {
      await host.close();
    }
  },
  BROWSER_MS,
);

/** Load the consent fixture into a page of the site. */
const withFixture = (page) =>
  page.evaluate(async () => {
    window.consentFixture = await import("/consent-fixture.mjs");
  });

/**
 * Leave the record a tab keeps when it goes, under the permissions it holds
 * now (see support/consentPage.ts), on the room page where a room lives.
 */
async function keep(page, kept) {
  // A bare /r/ opens the picker. Seed the vault on an actual room-page entry,
  // after its invitation was read locally and before anyone contacts a server.
  await page.goto(roomLink(card));
  await joinButton(page).waitFor();
  await withFixture(page);
  await page.evaluate(async (kept) => {
    const c = window.consentFixture;
    await c.keepForReload(kept, await c.startInvitationGeneration());
  }, kept);
}

/** Purge the identity, as Settings does: the server permissions stay, the
 * rooms joined under them are forgotten (usePurge.tsx). */
const purgeIdentity = (page) =>
  page.evaluate(() =>
    window.consentFixture.forgetJoinedInvitations(() => localStorage),
  );

const retainedClaim = (page) =>
  page.evaluate(
    (key) => sessionStorage.getItem(key) !== null,
    GROUP_HANDOFF_KEY,
  );

test(
  "Rooms and Back return an empty room's host to the same scannable invitation until Leave room",
  async () => {
    const page = await context.newPage();
    const button = (name, scope = page) =>
      scope.getByRole("button", { name, exact: true });
    const host = page.getByText("You are the host", { exact: true });
    const menu = page.getByRole("dialog", {
      name: "Invite someone",
      exact: true,
    });
    const qr = page.getByRole("dialog", { name: "Scan to join", exact: true });
    const label = "QR code for the room link";
    try {
      await page.setViewportSize({ width: 1366, height: 768 });
      await page.goto(origin + "/r/");
      await button("Create room").click();
      await host.waitFor();
      await page.waitForURL(/\/r\/#invite=1\./u);
      const address = page.url();
      const another = page.getByRole("link", { name: "Open another room" });
      expect(await another.getAttribute("target")).toBe("_blank");
      expect(await another.getAttribute("rel")).toContain("noopener");

      const checkQr = async (scope, escape) => {
        const show = button("Show QR code", scope);
        await show.click();
        const image = qr.getByRole("img", { name: label, exact: true });
        await image.waitFor();
        // Check for clipping before any screenshot or click can scroll the dialog.
        await page.waitForFunction((label) => {
          const canvas = document.querySelector(
            `canvas[aria-label="${label}"]`,
          );
          return canvas?.width > 1 && !canvas.closest("[data-enter]");
        }, label);
        const visible = (node) => {
          const box = node.getBoundingClientRect();
          const points = [0.01, 0.5, 0.99];
          return points.every((x) =>
            points.every((y) =>
              node.contains(
                document.elementFromPoint(
                  box.x + x * box.width,
                  box.y + y * box.height,
                ),
              ),
            ),
          );
        };
        const hide = button("Hide QR code", qr);
        expect(await image.evaluate(visible)).toBe(true);
        expect(await hide.evaluate(visible)).toBe(true);
        const box = await image.boundingBox();
        expect(box.width).toBeGreaterThanOrEqual(240);
        expect(Math.abs(box.width - box.height)).toBeLessThanOrEqual(1);
        const scanned = new URL(await scanInviteQr(page, label));
        expect(scanned.hash === new URL(address).hash).toBe(true);
        if (escape) await page.keyboard.press("Escape");
        else await hide.click();
        await qr.waitFor({ state: "hidden" });
        await show.waitFor();
      };

      for (const phone of [false, true]) {
        if (phone) {
          await page.setViewportSize({ width: 320, height: 568 });
          await button("Open room menu").click();
        }
        await page.getByRole("link", { name: "Blog", exact: true }).click();
        await page
          .getByRole("heading", { name: "Field notes", exact: true })
          .waitFor();
        if (phone) await page.goBack();
        else
          await page
            .getByRole("navigation", { name: "Site navigation" })
            .getByRole("link", { name: "Rooms", exact: true })
            .click();
        await host.waitFor();
        await page.waitForURL(/\/r\/#invite=1\./u);
        expect(page.url() === address).toBe(true);
        await checkQr(page.getByRole("main"), false);
        if (phone) await button("Open room menu").click();
        await button("Invite to room").click();
        await checkQr(menu, true);
        await button("Close", menu).click();
        if (phone) await button("Close room menu").click();
      }

      // Following another invitation in this document never replaces the host.
      await page.evaluate(
        (hash) => {
          location.hash = hash;
        },
        new URL(roomLink(card)).hash,
      );
      await button("Stay here").click();
      await host.waitFor();
      await page.waitForURL(/\/r\/#invite=1\./u);
      expect(page.url() === address).toBe(true);

      await button("Leave room").click();
      await button("Leave and clear").click();
      await button("Create room").waitFor();
      expect(page.url()).toBe(origin + "/r/");
      expect(await retainedClaim(page)).toBe(false);
    } finally {
      await page.close();
    }
  },
  BROWSER_MS,
);

test(
  "refreshing an article keeps that tab's room available from Rooms",
  async () => {
    const page = await context.newPage();
    try {
      await page.goto(origin + "/r/");
      await page
        .getByRole("button", { name: "Create room", exact: true })
        .click();
      const host = page.getByText("You are the host", { exact: true });
      await host.waitFor();
      const id = await page.evaluate(() => history.state.roomGroupId);
      expect(id).toBeTruthy();
      await page.getByRole("link", { name: "Blog", exact: true }).click();
      await page.waitForURL(origin + "/blog/");
      await page.reload();
      await page
        .getByRole("heading", { name: "Field notes", exact: true })
        .waitFor();
      await page
        .getByRole("navigation", { name: "Site navigation" })
        .getByRole("link", { name: "Rooms", exact: true })
        .click();
      await host.waitFor();
      expect(await page.evaluate(() => history.state.roomGroupId)).toBe(id);
    } finally {
      await page.close();
    }
  },
  BROWSER_MS,
);

test(
  "a room link contacts nobody before Join, nor after a failed admission or with a changed server",
  async () => {
    const page = await context.newPage();
    const join = joinButton(page);
    await page.goto(roomLink(card));
    await join.waitFor();
    // The card says who sees what before anything is asked of a server.
    await page
      .getByText(/can see your IP when contacted/u)
      .first()
      .waitFor();
    expect(await contacts(page)).toEqual(QUIET);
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
      expect(await contacts(page)).toEqual(QUIET);
      await join.waitFor();
    };
    // This profile approved the introduction servers on the preceding tap,
    // but its rejected reservation never installed a membership certificate.
    await noContactUntilJoin(
      roomLink(newGroupEntry("b".repeat(32), "d".repeat(64), true)),
    );
    await noContactUntilJoin(roomLink(card));
    const changed = {
      ...card,
      service: {
        kind: "custom",
        origins: [hostedStores()[0], "https://second.invalid"],
        windowMs: 500,
      },
    };
    await page.goto("about:blank");
    await page.goto(roomLink(changed));
    await join.waitFor();
    await page
      .getByText(new URL(hostedStores()[0]).host + " and second.invalid", {
        exact: true,
      })
      .waitFor();
    expect(await contacts(page)).toEqual(QUIET);
    await page.close();
  },
  BROWSER_MS,
);

// The permissions approved above stay; a purge of the identity forgets the
// rooms joined under them. A tab that kept its room, or a join, from before
// the purge comes back to a page that says so and contacts nobody.
test(
  "a room kept from before a purge does not reconnect",
  async () => {
    const page = await context.newPage();
    await keep(page, { room: true });
    await purgeIdentity(page);
    await page.reload();
    await page
      .getByText("Room permissions were cleared. Open the link to join again.")
      .waitFor();
    expect(await retainedClaim(page)).toBe(false);
    expect(await contacts(page)).toEqual(QUIET);
    await page.close();
  },
  BROWSER_MS,
);

test(
  "a join by link kept from before a purge asks first, then does not reconnect",
  async () => {
    const page = await context.newPage();
    await keep(page, { link: groupEntryLink(card) });
    await purgeIdentity(page);
    await page.reload();
    const join = joinButton(page);
    await join.waitFor();
    expect(await contacts(page)).toEqual(QUIET);
    await join.click();
    await page
      .getByText("Room permissions were cleared. Open the link to join again.")
      .waitFor();
    expect(await retainedClaim(page)).toBe(false);
    expect(await contacts(page)).toEqual(QUIET);
    await page.close();
  },
  BROWSER_MS,
);

test(
  "a join by words kept from before a purge does not reconnect",
  async () => {
    const page = await context.newPage();
    await keep(page, { words: true });
    await purgeIdentity(page);
    await page.reload();
    await page
      .getByText(
        "Room permissions were cleared. Type the words and PIN to join again.",
      )
      .waitFor();
    expect(await retainedClaim(page)).toBe(false);
    expect(await contacts(page)).toEqual(QUIET);
    await page.close();
  },
  BROWSER_MS,
);

test(
  "a room reloaded without its server permissions asks again before it contacts a server",
  async () => {
    const page = await context.newPage();
    await keep(page, { room: true });
    await page.evaluate(
      (key) => localStorage.removeItem(key),
      SERVER_NOTICE_KEY,
    );
    await page.reload();
    // The room's card says who sees what, and waits for a tap.
    await page
      .getByText(/can see your IP when contacted/u)
      .first()
      .waitFor();
    await expect(page.getByText(CLEARED).count()).resolves.toBe(0);
    expect(await contacts(page)).toEqual(QUIET);
    await page.close();
  },
  BROWSER_MS,
);

test(
  "two tabs share one approval generation, and a purge in one revokes the other's",
  async () => {
    // Two real same-origin tabs race their first admission, then one forgets
    // the identity while the other still has a pending admission.
    const tabs = [await context.newPage(), await context.newPage()];
    await Promise.all(tabs.map((tab) => tab.goto(origin + "/robots.txt")));
    await tabs[0].evaluate(() => localStorage.clear());
    await Promise.all(tabs.map(withFixture));
    const generations = await Promise.all(
      tabs.map((tab) =>
        tab.evaluate(() => window.consentFixture.startInvitationGeneration()),
      ),
    );
    expect(generations[0]).toBe(generations[1]);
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
      expect(
        await tab.evaluate(
          ({ digests, anchors }) =>
            digests.map((digest, i) =>
              window.consentFixture.invitationConsent(digest, anchors[i]),
            ),
          { digests, anchors },
        ),
      ).toEqual(["accepted", "accepted"]);
    await tabs[1].evaluate(() => {
      window.consentFixture.acceptServerTerms("https://operator.test");
      window.consentFixture.forgetJoinedInvitations(() => localStorage);
    });
    await tabs[1].evaluate(() =>
      window.consentFixture.startInvitationGeneration(),
    );
    expect(
      await tabs[0].evaluate(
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
    ).toEqual([true, "no history"]);
    for (const tab of tabs) await tab.close();
  },
  BROWSER_MS,
);

test(
  "Web Push requires an explicit gesture and local alerts remove the subscription",
  async () => {
    const page = await context.newPage();
    try {
      await page.goto(origin + "/r/");
      await page.evaluate(() => {
        window.alertSteps = [];
        const notifications = {
          permission: "default",
          async requestPermission() {
            window.alertSteps.push(
              navigator.userActivation.isActive ? "gesture" : "automatic",
            );
            return (notifications.permission = "granted");
          },
        };
        Object.defineProperty(window, "Notification", { value: notifications });
        let subscribed = false;
        const subscription = {
          endpoint: "https://push.example/device",
          async unsubscribe() {
            window.alertSteps.push("unsubscribe");
            subscribed = false;
            return true;
          },
        };
        const pushManager = {
          async getSubscription() {
            return subscribed ? subscription : null;
          },
          async subscribe() {
            window.alertSteps.push("subscribe");
            subscribed = true;
            return subscription;
          },
        };
        Object.defineProperty(navigator, "serviceWorker", {
          value: { getRegistration: async () => ({ pushManager }) },
        });
        const fetchResource = window.fetch;
        window.fetch = async (input, init) => {
          const path = new URL(
            input instanceof Request ? input.url : input,
            location.href,
          ).pathname;
          if (!path.startsWith("/service/alerts/v1/"))
            return fetchResource(input, init);
          window.alertSteps.push(path);
          return Response.json(
            path.endsWith("/key")
              ? {
                  publicKey: Uint8Array.of(4, ...new Uint8Array(64)).toBase64({
                    alphabet: "base64url",
                    omitPadding: true,
                  }),
                }
              : { ticket: "setup" },
          );
        };
      });
      const steps = () => page.evaluate(() => window.alertSteps);
      await page
        .getByRole("button", { name: "Settings", exact: true })
        .first()
        .click();
      const local = page.getByRole("radio", {
        name: "This browser while open",
      });
      expect(await local.isChecked()).toBe(true);
      expect(await steps()).toEqual([]);
      await page.getByRole("radio", { name: "Web Push when closed" }).click();
      await page.getByText("Web Push is on for rooms you open next.").waitFor();
      expect(await steps()).toEqual([
        "gesture",
        "/service/alerts/v1/key",
        "subscribe",
        "/service/alerts/v1/subscribe",
      ]);
      await local.click();
      await page.waitForFunction(() =>
        window.alertSteps.includes("unsubscribe"),
      );
      expect(await local.isChecked()).toBe(true);
      expect(await contacts(page)).toEqual(QUIET);
    } finally {
      await page.close();
    }
  },
  BROWSER_MS,
);
