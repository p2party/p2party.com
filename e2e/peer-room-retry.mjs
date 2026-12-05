// A join that fails is no dead end: the room tries once more by itself, then
// offers Try again, and never shows what a library or a server said.
//
// Three guests open one room's link. For the first, the room's own link
// drops once: the join recovers without a tap. For the second it drops twice:
// the failure names the problem in the site's words and Try again joins. The
// third cannot reach one of the two introduction stores: same recovery.
//
// Run through the hosted fixture, as e2e/blind-private-group.mjs is.
import { hostedFixture } from "./hosted-loopback.mjs";
import assert from "node:assert/strict";
import { chromium } from "playwright";
import pilot from "../vendor/rendezvous-pilot.json" with { type: "json" };
import { button, copy } from "./private-group-browser.mjs";

const origin = new URL(process.env.APP_URL ?? "http://127.0.0.1:5379").origin;
const { proxy: port, stun } = hostedFixture(origin);
// The room's own data channel, as lib/dynamicGroupLink labels it.
const ROOM_CHANNEL = "p2party-incremental-group-v5";
const NAMED_ROOM =
  "Use words and a PIN instead (opens a separate room; our server will see who joins)";
const browser = await chromium.launch({
  args: [
    "--host-resolver-rules=" +
      pilot.stores
        .map((s) => "MAP " + new URL(s).hostname + ":443 127.0.0.1:" + port)
        .join(","),
    "--no-proxy-server",
    "--allow-loopback-in-peer-connection",
    "--disable-features=WebRtcHideLocalIpsWithMdns",
  ],
});

/** A visitor whose first `drops` links to the room end before they open. */
async function visitor(drops = 0) {
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 390, height: 700 },
  });
  await context.grantPermissions(["local-network-access"], { origin });
  // Only this machine: the site, and the stores the fixture stands in for.
  await context.route(
    (url) =>
      url.origin !== origin &&
      !pilot.stores.includes(url.origin) &&
      ["http:", "https:"].includes(url.protocol),
    (route) => route.abort(),
  );
  await context.addInitScript(
    ({ stunPort, drops, label }) => {
      window.__groupClipboard = "";
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: {
          writeText: async (text) => {
            window.__groupClipboard = text;
          },
        },
      });
      // Everything the page ever shows, to check afterwards.
      window.__shown = new Set();
      const note = () => {
        for (const line of (document.body?.innerText ?? "").split("\n"))
          if (line.trim()) window.__shown.add(line.trim());
      };
      new MutationObserver(note).observe(document, {
        childList: true,
        subtree: true,
        characterData: true,
      });
      let remaining = drops;
      const RTC = window.RTCPeerConnection;
      window.RTCPeerConnection = class extends RTC {
        constructor(config) {
          super(
            config?.iceServers
              ? {
                  ...config,
                  iceServers: config.iceServers.map((server) => ({
                    ...server,
                    urls: [server.urls]
                      .flat()
                      .map((url) =>
                        url.replace(
                          "stun:stun.p2party.com:3478",
                          "stun:127.0.0.1:" + stunPort,
                        ),
                      ),
                  })),
                }
              : config,
          );
          // The room's own link ends before it opens, as it did on the
          // phone: the page's code never gets the channel and finds its
          // connection closed. This listener is the connection's first, so
          // it runs before the page's.
          this.addEventListener("datachannel", (event) => {
            if (event.channel.label !== label || remaining-- <= 0) return;
            event.stopImmediatePropagation();
            this.close();
            this.dispatchEvent(new Event("connectionstatechange"));
          });
        }
      };
    },
    { stunPort: stun, drops, label: ROOM_CHANNEL },
  );
  const page = await context.newPage();
  page.setDefaultTimeout(85000);
  return page;
}
const shown = (page) => page.evaluate(() => [...window.__shown]);
/** Waits; on a timeout, the error carries what the page showed and its
 * connection report, if it offers one. */
const within = async (page, wait) => {
  try {
    return await wait;
  } catch (error) {
    const report = await button(page, "Copy connection report")
      .click({ timeout: 2000 })
      .then(() => page.evaluate(() => window.__groupClipboard))
      .catch(() => "none");
    throw Error(
      "The page showed: " +
        JSON.stringify(await shown(page)) +
        "\nConnection report: " +
        report,
      { cause: error },
    );
  }
};
const members = (page, count) =>
  within(
    page,
    page.waitForFunction(
      (n) =>
        document.querySelectorAll('ul[aria-label="Room members"] li').length ===
        n,
      count,
    ),
  );
const failed = (page) =>
  page
    .getByRole("main")
    .getByRole("region", { name: "Couldn’t join the room", exact: true });
/** Nothing of a library's or a server's own words reached the page. */
function assertPlain(lines) {
  const internal = lines.filter((line) =>
    /WebRTC|data channel|blindRendezvous|Prototype|\bstores?\b|peer closed|TypeError|fetch/iu.test(
      line,
    ),
  );
  assert.deepEqual(internal, [], "The page showed internal text");
}

try {
  const host = await visitor();
  await host.goto(origin);
  await button(host, "Create a room").click();
  await button(host.getByRole("dialog"), "Create room").click();
  await host.waitForURL(origin + "/r/");
  const link = new URL(await copy(host, "Copy link"));
  const open = async (guest) => {
    await guest.goto(origin + link.pathname + link.hash);
    await button(guest, "Join").click();
  };

  // One drop: the join recovers by itself.
  const first = await visitor(1);
  await open(first);
  await members(first, 2);
  const firstSaw = await shown(first);
  assert.ok(
    firstSaw.includes("That didn’t connect. Trying once more…"),
    "The second try says what it is doing",
  );
  assert.ok(!firstSaw.includes("Couldn’t join the room"));
  assert.equal(await button(first, "Try again").count(), 0);
  assertPlain(firstSaw);

  // Two drops: the room says so plainly and offers every way on.
  const second = await visitor(2);
  await open(second);
  await within(second, failed(second).waitFor());
  assert.equal(
    await failed(second).getByRole("alert").innerText(),
    "The connection dropped before the room let you in.",
  );
  const ways = await failed(second).getByRole("button").allInnerTexts();
  assert.ok(
    ways.indexOf("Try again") >= 0 &&
      ways.indexOf("Try again") < ways.indexOf(NAMED_ROOM),
    "Try again comes first, then the separate words-and-PIN room: " + ways,
  );
  const report = await copy(second, "Copy connection report");
  assert.equal(report.match(/ failed problem=dropped error=\w+/gu)?.length, 2);
  await button(second, "Try again").click();
  await members(second, 3);
  assertPlain(await shown(second));

  // One of the two stores cannot be reached: the introduction cannot start.
  const third = await visitor();
  const unreachable = (route) => route.abort("connectionfailed");
  const second_store = (url) => url.origin === pilot.stores[1];
  await third.route(second_store, unreachable);
  await open(third);
  await within(third, failed(third).waitFor());
  assert.equal(
    await failed(third).getByRole("alert").innerText(),
    "The introduction service could not be reached. Check your connection and try again.",
  );
  assert.equal(
    (await copy(third, "Copy connection report")).match(
      / failed problem=service error=\w+/gu,
    )?.length,
    2,
  );
  await third.unroute(second_store, unreachable);
  await button(third, "Try again").click();
  await members(third, 4);
  assertPlain(await shown(third));

  console.log(
    JSON.stringify({
      recoveredWithoutATap: true,
      droppedTwiceThenTryAgain: true,
      serviceUnreachableThenTryAgain: true,
      internalTextShown: 0,
      members: 4,
    }),
  );
} finally {
  await browser.close();
}
