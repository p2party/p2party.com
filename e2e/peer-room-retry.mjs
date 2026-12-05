// A join that fails is no dead end: the room tries once more by itself, then
// offers Try again, and never shows what a library or a server said.
//
// Three guests open one room's link. For the first, the room's own link
// drops once: the join recovers without a tap. For the second it drops twice:
// the failure names the problem in the site's words and Try again joins. The
// third cannot reach one of the two introduction stores: same recovery.
//
// Then the link that breaks after the room has acted and before the guest
// knows: once the room has added the guest, and once it has seated it. In a
// room of two and in a room of three the guest must come in without a tap, as
// the same identity: one addition, one seat, nobody left behind in the
// roster. A seat nobody took keeps no one out, and someone who left and comes
// back is a new member.
//
// First, what the website can tell before anyone taps Join: nothing. A room
// link and a words-and-PIN address ask it for the same files.
//
// Run through the hosted fixture, as e2e/blind-private-group.mjs is.
import { hostedFixture } from "./hosted-loopback.mjs";
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import pilot from "../vendor/rendezvous-pilot.json" with { type: "json" };
import {
  button,
  copy,
  messageRows,
  textbox,
} from "./private-group-browser.mjs";

const origin = new URL(process.env.APP_URL ?? "http://127.0.0.1:5379").origin;
const { proxy: port, stun } = hostedFixture(origin);
// The room's own data channel, as lib/dynamicGroupLink labels it.
const ROOM_CHANNEL = "p2party-incremental-group-v6";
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

/**
 * A visitor whose first `ends` links to the room end before they open. With
 * `hold`, everything its first room link brings arrives `hold` ms late, and
 * `window.cutRoomLink()` ends that link with whatever it still holds.
 */
async function visitor({ ends = 0, hold = 0 } = {}) {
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
    ({ stunPort, ends, hold, label }) => {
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
      let remaining = ends,
        slowed = !hold;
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
            const { channel } = event;
            if (channel.label !== label) return;
            if (remaining-- > 0) {
              event.stopImmediatePropagation();
              this.close();
              this.dispatchEvent(new Event("connectionstatechange"));
            } else if (!slowed) {
              // Or it opens, and what the room sends takes `hold` ms longer
              // to arrive, in order, so the room can act before this tab
              // learns of it.
              slowed = true;
              const late = new WeakSet();
              let cut = false,
                due = 0;
              channel.addEventListener("message", (event) => {
                if (late.has(event)) return;
                event.stopImmediatePropagation();
                due = Math.max(due, performance.now() + hold);
                setTimeout(() => {
                  if (cut) return;
                  const again = new MessageEvent("message", {
                    data: event.data,
                  });
                  late.add(again);
                  channel.dispatchEvent(again);
                }, due - performance.now());
              });
              window.cutRoomLink = () => {
                cut = true;
                channel.close();
              };
            }
          });
        }
      };
    },
    { stunPort: stun, ends, hold, label: ROOM_CHANNEL },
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

/** A room on the room page, and the link its host copies. */
async function room() {
  const host = await visitor();
  await host.goto(origin);
  await button(host, "Create a room").click();
  await button(host.getByRole("dialog"), "Create room").click();
  await host.waitForURL(origin + "/r/");
  return { host, link: new URL(await copy(host, "Copy link")) };
}

/** Every visit to the room page fetches the room's code once it is idle, so
 * until Join the files asked of the website do not say whether a room link
 * was opened. In Chromium and in WebKit. */
async function sameFiles() {
  const { host, link } = await room();
  const other = await webkit.launch();
  // In WebKit the page only has to load: nothing connects before Join.
  const plain = async () => {
    const context = await other.newContext();
    await context.route(
      (url) =>
        url.origin !== origin && ["http:", "https:"].includes(url.protocol),
      (route) => route.abort(),
    );
    const page = await context.newPage();
    page.setDefaultTimeout(85000);
    return page;
  };
  const asked = async (address, ready, open = visitor) => {
    const page = await open();
    const files = new Set();
    page.on("request", (request) => {
      const url = new URL(request.url());
      if (url.protocol !== "blob:") files.add(url.origin + url.pathname);
    });
    await page.goto(address);
    await ready?.(page);
    await page.waitForTimeout(6000);
    await page.context().close();
    return [...files].sort();
  };
  const byBrowser = {};
  for (const [name, open] of [
    ["chromium", visitor],
    ["webkit", plain],
  ]) {
    const byLink = await asked(
      origin + link.pathname + link.hash,
      (page) => button(page, "Join").waitFor(),
      open,
    );
    assert.ok(
      byLink.length > 10 && byLink.every((file) => file.startsWith(origin)),
    );
    for (const address of ["/r/", "/r/#local." + "0123456789abcdef".repeat(2)])
      assert.deepEqual(
        await asked(origin + address, undefined, open),
        byLink,
        name + ": a room link asks the website for what " + address + " asks",
      );
    byBrowser[name] = byLink.length;
  }
  await other.close();
  await host.context().close();
  return { sameFilesUntilJoin: byBrowser };
}

/** A join that fails recovers by itself, or says so plainly and offers
 * Try again. */
async function failures() {
  const { host, link } = await room();
  const open = async (guest) => {
    await guest.goto(origin + link.pathname + link.hash);
    await button(guest, "Join").click();
  };

  // One drop: the join recovers by itself.
  const first = await visitor({ ends: 1 });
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
  const second = await visitor({ ends: 2 });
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
  await host.context().close();
  return {
    recoveredWithoutATap: true,
    droppedTwiceThenTryAgain: true,
    serviceUnreachableThenTryAgain: true,
    internalTextShown: 0,
    members: 4,
  };
}

const SECOND_TRY = "That didn’t connect. Trying once more…";
/** How late the cut guest's room link delivers what the room sends. */
const HOLD_MS = 400;

/** The link that breaks after the room has acted and before the guest has
 * learned it. A text each way shows the two are connected, not only listed. */
async function cutLinks() {
  const say = async (from, to) => {
    const text = "seat " + crypto.randomUUID();
    await textbox(from, "Message").fill(text);
    await within(from, button(from, "Send message").click());
    await within(to, messageRows(to).filter({ hasText: text }).waitFor());
  };
  const roster = (page) =>
    page.locator('ul[aria-label="Room members"]').first();
  const epoch = (page) =>
    roster(page).getAttribute("data-membership-epoch").then(Number);
  /** The members the owner lists, by the labels the room gives them. */
  const listed = (page) => roster(page).locator("li").allInnerTexts();
  /**
   * A guest joins and its link breaks once the owner's roster has moved
   * `changes` steps past `before`: 1 once the room has added the guest, 2
   * once it has seated it. Its link brings everything late, so the guest
   * has not heard. It must come in by itself as the identity it had.
   */
  const brokenJoin = async (owner, link, changes, before) => {
    const guest = await visitor({ hold: HOLD_MS });
    await guest.goto(origin + link.pathname + link.hash);
    await button(guest, "Join").click();
    await within(
      owner,
      owner.waitForFunction(
        (at) =>
          Number(
            document.querySelector('ul[aria-label="Room members"]')?.dataset
              .membershipEpoch,
          ) >= at,
        before + changes,
        { polling: 10 },
      ),
    );
    await guest.evaluate(() => window.cutRoomLink());
    return { guest, cutAt: Date.now() };
  };
  /** Resolves with the seconds from the cut to both lists naming the guest. */
  const recovered = async (owner, { guest, cutAt }, size, before) => {
    await members(guest, size);
    await members(owner, size);
    const seconds = Math.round((Date.now() - cutAt) / 100) / 10;
    await say(owner, guest);
    await say(guest, owner);
    const saw = await shown(guest);
    assert.ok(
      saw.includes(SECOND_TRY),
      "The guest had not learned of the change, and tried again by itself",
    );
    assert.ok(
      !saw.includes("Couldn’t join the room"),
      "The broken link recovered without a tap",
    );
    assert.equal(await button(guest, "Try again").count(), 0);
    assertPlain(saw);
    // One addition and one seat: a second identity would have cost the room
    // more changes and left a seat nobody holds.
    assert.equal(await epoch(owner), before + 2);
    return seconds;
  };
  const cuts = [];
  for (const [changes, point] of [
    [1, "added"],
    [2, "seated"],
  ]) {
    const { host: owner, link } = await room();
    for (const size of [2, 3]) {
      const before = await epoch(owner);
      const broken = await brokenJoin(owner, link, changes, before);
      const seconds = await recovered(owner, broken, size, before);
      cuts.push({ cut: point, size, seconds });
    }
    await owner.context().close();
  }

  // A seat nobody took keeps no one out: its guest never comes back, and
  // the room of one admits someone else.
  const { host: owner, link } = await room();
  const start = await epoch(owner);
  const gone = await brokenJoin(owner, link, 1, start);
  await gone.guest.context().close();
  const third = await visitor();
  await third.goto(origin + link.pathname + link.hash);
  await button(third, "Join").click();
  await members(third, 2);
  await members(owner, 2);
  await say(owner, third);
  await say(third, owner);
  assert.equal(await epoch(owner), start + 3);

  // Someone who leaves and comes back with a new identity is a new member.
  const [, leaving] = await listed(owner);
  await button(third, "Leave room").click();
  await members(owner, 1);
  await third.context().close();
  const back = await visitor();
  await back.goto(origin + link.pathname + link.hash);
  await button(back, "Join").click();
  await members(back, 2);
  await members(owner, 2);
  const [, returned] = await listed(owner);
  assert.notEqual(returned, leaving, "A new identity, listed as a new member");
  assert.equal(await epoch(owner), start + 6);
  await say(back, owner);
  await owner.context().close();
  return {
    cutAndRecovered: cuts,
    thirdAdmittedPastUntakenSeat: true,
    returnedWithNewIdentityIsNewMember: true,
  };
}

// ROOM_RETRY_CASES=cuts runs one part; the default runs all three.
const cases = { files: sameFiles, failures, cuts: cutLinks };
try {
  const results = {};
  for (const name of (
    process.env.ROOM_RETRY_CASES ?? "files,failures,cuts"
  ).split(",")) {
    assert.ok(Object.hasOwn(cases, name), "Unknown case " + name);
    Object.assign(results, await cases[name]());
  }
  console.log(JSON.stringify(results));
} finally {
  await browser.close();
}
