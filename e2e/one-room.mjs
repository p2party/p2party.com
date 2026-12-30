// One room, every way in, against a local stack: p2party-server (signal and
// introduce roles) on loopback, its two introduction stores standing in for
// the hosted ones, and a site built to name that server
// (VITE_SERVER_DIRECTORY). See e2e/one-room-stack.sh.
//
//   APP_URL=http://127.0.0.1:5840 BROWSER=chromium VIEWPORT=390x700 \
//   SHOTS=/path/to/screenshots node e2e/one-room.mjs
//
// On machines where separate WebKit profiles cannot resolve each other's
// mDNS names, set WEBKIT_LOOPBACK_MDNS=1 for a same-machine stack run.
// This tests the room flows over real data channels but does not test the
// browser's mDNS resolution or connectivity between different devices.
// Leave unset for ordinary browser runs.
//
// The maker creates the room with the words-and-PIN switch on. Guests come
// in by the link through the stores, by the link with the stores blocked
// (the link's own backup way, nothing asked), and by the words and the PIN;
// on those two doors, the room link between the guest and the maker names
// the door operator's lookup server on both pages.
// Text and a file go both ways, a reload returns to the same seat, a reload
// in the middle of a join by words comes back as the same identity, the
// coordinator of a room of two who reloads comes back as a member while the
// link still lets a newcomer in, a guest
// whose link is cut as it is added or seated comes in without a tap, a
// mistyped PIN ends in plain words with Try again, a member who did not
// turn the words on turns them off and the words then find nothing. The
// room stays connected on other pages of the site until an explicit leave.
// An old named room link, a link from the previous release and a tab reloaded
// out of an old room show the retired notice. Each Join is timed to the
// moment the page is in the room.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { chromium, firefox, webkit } from "playwright";
import { downloadHash } from "./private-group-browser.mjs";
import { strayGreys } from "./surfaces.mjs";
import {
  inspectIdlePanel,
  inspectTwoPersonStage,
  inspectVoiceStage,
  blockRoomBeforeArrival,
  restoreRoomAudio,
  exerciseIncomingSettings,
  watchCallEncoders,
} from "./room-call-playback.mjs";

const origin = new URL(process.env.APP_URL ?? "http://127.0.0.1:5840").origin;
const stack =
  process.env.STACK_URL ??
  (new URL(origin).hostname === "127.0.0.1"
    ? "http://127.0.0.1:55611"
    : undefined);
const engine = process.env.BROWSER === "webkit" ? webkit : chromium;
const [width, height] = (process.env.VIEWPORT ?? "390x700")
  .split("x")
  .map(Number);
const shots = process.env.SHOTS;
const only = process.env.SCENARIOS?.split(",");
const debug = !!process.env.DEBUG;
const frontendPermissions = /^Permissions-Policy: (.+)$/m.exec(
  readFileSync(new URL("../docs/deployment.md", import.meta.url), "utf8"),
)[1];
const tag = `${process.env.BROWSER ?? "chromium"}-${width}x${height}`;
const STORES = [
  "https://validator-1.p2party.com",
  "https://validator-2.p2party.com",
];
// The operator's lookup server, as e2e/one-room-stack.sh has the second
// server publish it.
const LOOKUP = "stun:stun.p2party.com:3478";
if (shots) mkdirSync(shots, { recursive: true });

const launchOptions =
  engine === chromium && stack
    ? {
        args: [
          "--no-proxy-server",
          "--use-fake-device-for-media-stream",
          "--use-fake-ui-for-media-stream",
          "--allow-loopback-in-peer-connection",
          "--disable-features=WebRtcHideLocalIpsWithMdns",
          ...(only?.length === 1 && only[0] === "offline-pickup"
            ? ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"]
            : []),
        ],
      }
    : {};
const browser = await engine.launch(launchOptions);
const crossBrowser =
  process.env.ROOM_CALL_CROSS_ENGINE && engine === webkit
    ? await chromium.launch({
        args: [
          "--no-proxy-server",
          "--use-fake-device-for-media-stream",
          "--use-fake-ui-for-media-stream",
          "--allow-loopback-in-peer-connection",
          "--disable-features=WebRtcHideLocalIpsWithMdns",
        ],
      })
    : undefined;
const timings = [];
const contexts = [];

/**
 * A browser of its own. `stores: false` blocks the introduction stores. With
 * `hold`, everything its first room link brings arrives `hold` ms late, and
 * `window.cutRoomLink()` ends that link with whatever it still holds: the
 * room can act before this tab learns of it.
 */
async function visitor({
  stores = true,
  hold = 0,
  peerBrowser = browser,
} = {}) {
  const context = await peerBrowser.newContext({
    viewport: { width, height },
    acceptDownloads: true,
    ignoreHTTPSErrors: Boolean(stack),
    // A worker would answer later page loads past the route below that
    // adds the headers.
    serviceWorkers: "block",
  });
  contexts.push(context);
  // Closing a context disposes its fetched responses, sometimes while a
  // background store read is between fetch and fulfill. Fail live requests.
  const fulfill = async (route, options) => {
    try {
      await route.fulfill(options);
    } catch (error) {
      if (
        !context.isClosed() ||
        !error.message.includes("Fetch response has been disposed")
      )
        throw error;
    }
  };
  if (stack && only?.some((n) => n.startsWith("room-calls"))) {
    await context.route(
      (url) => url.origin === origin,
      async (route) => {
        if (route.request().resourceType() !== "document")
          return route.continue();
        const response = await route.fetch();
        return fulfill(route, {
          response,
          headers: {
            ...response.headers(),
            "permissions-policy": frontendPermissions,
          },
        });
      },
    );
  }
  if (peerBrowser.browserType() === chromium)
    await context
      .grantPermissions(["local-network-access"], { origin })
      .catch(() => {});
  await context.route(
    (url) =>
      ["http:", "https:"].includes(url.protocol) && url.origin !== origin,
    async (route) => {
      const url = new URL(route.request().url());
      if (debug) console.log("request", url.origin, url.pathname);
      if (!stack) {
        if (!stores && STORES.includes(url.origin)) return route.abort();
        return route.continue();
      }
      if (!stores || !STORES.includes(url.origin)) return route.abort();
      // The stores live on the local server, which tells them apart by Host.
      const response = await route
        .fetch({
          url: stack + url.pathname + url.search,
          headers: { ...route.request().headers(), host: url.host },
        })
        .catch(() => undefined);
      return response ? fulfill(route, { response }) : route.abort();
    },
  );
  const localWebKit =
    process.env.WEBKIT_LOOPBACK_MDNS === "1" &&
    peerBrowser.browserType() === webkit &&
    new URL(origin).hostname === "127.0.0.1" &&
    stack &&
    new URL(stack).hostname === "127.0.0.1";
  await context.addInitScript((resolveLocally) => {
    // Separate WebKit profiles on this machine cannot resolve one another's
    // mDNS host candidates. Resolve just those names at the receiving WebRTC
    // API, after the room has exchanged the original descriptions.
    const resolveHost = (text) =>
      resolveLocally
        ? text?.replace(
            /^((?:a=)?candidate:\S+ \d+ \S+ \d+ )[\da-f-]+\.local(?= \d+ typ host\b)/gim,
            (_, prefix) => prefix + "127.0.0.1",
          )
        : text;
    // Every peer connection the page makes: the ICE servers it names, and
    // whether a room link's channel opened on it.
    window.__callTracks = [];
    window.__callCaptures = 0;
    window.__watchCallCapture = () => {
      const devices = navigator.mediaDevices;
      if (
        !devices?.getUserMedia ||
        devices.getUserMedia === window.__watchedCapture
      )
        return;
      const capture = devices.getUserMedia.bind(devices);
      window.__watchedCapture = async (constraints) => {
        window.__callCaptures++;
        const stream = await capture(constraints);
        window.__callTracks.push(...stream.getTracks());
        return stream;
      };
      devices.getUserMedia = window.__watchedCapture;
    };
    window.__watchCallCapture();
    // Keep counters only. ICE addresses and descriptions never enter the evidence.
    const mediaIce = (window.__callIce = {
      descriptions: 0,
      candidates: 0,
      tracks: 0,
      transceivers: 0,
    });
    const isMediaDescription = (sdp) => /^m=(audio|video) /m.test(sdp ?? "");
    window.__peers = [];
    const RTC = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends RTC {
      async setLocalDescription(...args) {
        const result = await super.setLocalDescription(...args);
        if (isMediaDescription(this.localDescription?.sdp))
          mediaIce.descriptions++;
        return result;
      }
      async setRemoteDescription(...args) {
        const sdp = resolveHost(args[0]?.sdp);
        if (sdp !== args[0]?.sdp) args[0] = { type: args[0].type, sdp };
        const result = await super.setRemoteDescription(...args);
        if (isMediaDescription(this.remoteDescription?.sdp))
          mediaIce.descriptions++;
        return result;
      }
      addIceCandidate(candidate, ...rest) {
        const resolved = resolveHost(candidate?.candidate);
        if (resolved !== candidate?.candidate)
          candidate = {
            ...(candidate.toJSON?.() ?? candidate),
            candidate: resolved,
          };
        const mediaSection = this.remoteDescription?.sdp
          .split(/(?=^m=)/m)
          .find(
            (section, i) =>
              candidate &&
              (candidate.sdpMid != null
                ? section.split(/\r?\n/).includes("a=mid=" + candidate.sdpMid)
                : typeof candidate.sdpMLineIndex === "number" &&
                  i === candidate.sdpMLineIndex + 1),
          );
        if (isMediaDescription(mediaSection)) mediaIce.candidates++;
        return super.addIceCandidate(candidate, ...rest);
      }
      addTrack(...args) {
        mediaIce.tracks++;
        return super.addTrack(...args);
      }
      addTransceiver(...args) {
        mediaIce.transceivers++;
        return super.addTransceiver(...args);
      }
      constructor(config, ...rest) {
        super(config, ...rest);
        const peer = {
          ice: (config?.iceServers ?? []).flatMap(({ urls }) => [urls].flat()),
          room: false,
          pc: this,
          recoveryRecords: 0,
        };
        window.__peers.push(peer);
        const watch = (channel) => {
          if (channel.label === "p2party-room-peer-ice-v1") {
            peer.recovery = channel;
            channel.addEventListener("message", () => {
              peer.recoveryRecords++;
            });
          }
          if (!channel.label.startsWith("p2party-incremental-group-v")) return;
          peer.channel = channel;
          if (channel.readyState === "open") peer.room = true;
          channel.addEventListener("open", () => void (peer.room = true));
        };
        this.addEventListener("datachannel", ({ channel }) => watch(channel));
        const create = this.createDataChannel.bind(this);
        this.createDataChannel = (...args) => {
          const channel = create(...args);
          watch(channel);
          return channel;
        };
      }
    };
    window.__clip = "";
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: async (text) => void (window.__clip = text) },
    });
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
  }, localWebKit);
  if (hold)
    await context.addInitScript((hold) => {
      let slowed = false;
      const RTC = window.RTCPeerConnection;
      window.RTCPeerConnection = class extends RTC {
        constructor(config) {
          super(config);
          this.addEventListener("datachannel", ({ channel }) => {
            if (
              slowed ||
              !channel.label.startsWith("p2party-incremental-group-v")
            )
              return;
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
                const again = new MessageEvent("message", { data: event.data });
                late.add(again);
                channel.dispatchEvent(again);
              }, due - performance.now());
            });
            window.cutRoomLink = () => {
              cut = true;
              channel.close();
            };
          });
        }
      };
    }, hold);
  const page = await context.newPage();
  page.setDefaultTimeout(90_000);
  if (debug) {
    page.on("console", (m) => console.log("console", m.text()));
    page.on("websocket", (ws) => {
      console.log("websocket", ws.url());
      for (const [event, arrow] of [
        ["framesent", ">"],
        ["framereceived", "<"],
      ])
        ws.on(event, ({ payload }) =>
          console.log("ws" + arrow, String(payload).slice(0, 300)),
        );
    });
  }
  return page;
}

const button = (page, name) =>
  page.getByRole("button", { name, exact: true }).first();
const shown = (page) => page.evaluate(() => [...window.__shown]);
async function shot(page, name) {
  if (shots)
    await page.screenshot({
      path: join(shots, `${tag}-${name}.png`),
      animations: "disabled",
    });
}
async function copy(page, name) {
  await page.evaluate(() => void (window.__clip = ""));
  await within(page, button(page, name).waitFor());
  await button(page, name).click();
  await page.waitForFunction(() => window.__clip.length > 10);
  return page.evaluate(() => window.__clip);
}
/** Waits; a timeout says what the page showed. */
async function within(page, wait) {
  try {
    return await wait;
  } catch (error) {
    await shot(page, "failure").catch(() => {});
    throw Error("The page showed: " + JSON.stringify(await shown(page)), {
      cause: error,
    });
  }
}
const members = (page, n) =>
  within(
    page,
    page.waitForFunction(
      (n) =>
        document.querySelectorAll('ul[aria-label="Room members"] li').length ===
        n,
      n,
      { timeout: 90_000 },
    ),
  );
/** In the room: the composer takes a message. */
const inRoom = (page) =>
  within(
    page,
    page
      .getByRole("textbox", { name: "Message" })
      .and(page.locator(":enabled"))
      .waitFor({ timeout: 90_000 }),
  );
async function sendText(from, text) {
  await from.getByRole("textbox", { name: "Message" }).fill(text);
  await within(from, button(from, "Send message").click());
}
async function say(from, to, text) {
  await sendText(from, text);
  await within(
    to,
    to.getByRole("log").getByText(text, { exact: true }).waitFor(),
  );
}
/** Read another site page and return to the same live conversation. */
async function visitProtocol(page, back, sender) {
  await page.bringToFront();
  const address = page.url();
  const draft = page.getByRole("textbox", { name: "Message", exact: true });
  await draft.fill("Keep these unsent words");
  const text = back ? "While away before Back" : "While away before Rooms";
  const roster = page.locator('ul[aria-label="Room members"]').first();
  const epoch = await roster.getAttribute("data-membership-epoch");
  const channel = await page.evaluateHandle(
    () =>
      window.__peers.find((p) => p.room && p.channel.readyState === "open")
        ?.channel,
  );
  try {
    if (width < 1024)
      await button(page, "Open room menu").filter({ visible: true }).click();
    await page
      .getByRole("link", { name: "Protocol", exact: true })
      .filter({ visible: true })
      .first()
      .click();
    await page.waitForURL(origin + "/protocol/");
    await page.getByRole("heading", { name: "Rooms today" }).waitFor();
    assert.ok(await channel.evaluate((c) => c?.readyState === "open"));
    const rooms = page
      .getByRole("navigation", { name: "Site navigation" })
      .getByRole("link", { name: "Rooms", exact: true });
    if (sender) {
      await page.waitForFunction(() => document.title.startsWith("Protocol"));
      const title = await page.title();
      await sendText(sender, text);
      // Focusing this page still leaves the room unread.
      await page.bringToFront();
      await page.waitForFunction(
        (title) => document.title === "(1) " + title,
        title,
      );
      const badge = rooms.locator(".room-unread-badge");
      await badge.waitFor();
      assert.equal(await badge.innerText(), "1");
    }
    if (back) await page.goBack();
    else await rooms.click();
    await inRoom(page);
    await page.waitForFunction((url) => location.href === url, address);
    assert.equal(await draft.inputValue(), "Keep these unsent words");
    await draft.fill("");
    if (sender) {
      const log = page.getByRole("log");
      const row = log.locator(".message-row").filter({
        has: page.getByText(text, { exact: true }),
      });
      await row.getByText("Unread", { exact: true }).waitFor();
      const total = page.getByText("1 unread message", { exact: true });
      await total.waitFor();
      const mark = button(page, "Mark as read");
      await mark.waitFor();
      await page.waitForFunction(() =>
        document.title.startsWith("(1) Room · "),
      );
      await mark.click();
      await page.waitForFunction(() => document.title.startsWith("Room · "));
      await total.waitFor({ state: "hidden" });
      await mark.waitFor({ state: "hidden" });
      assert.equal(await log.getByText("Unread", { exact: true }).count(), 0);
      assert.equal(await page.locator(".room-unread-badge").count(), 0);
      await row.waitFor();
    }
    assert.equal(await roster.getAttribute("data-membership-epoch"), epoch);
    assert.ok(
      await channel.evaluate((c) => c?.readyState === "open"),
      "The original room connection stays open across site navigation",
    );
  } finally {
    await channel.dispose();
  }
}
async function sendFile(
  from,
  to,
  name,
  bytes,
  mimeType = "application/octet-stream",
) {
  await from.locator('input[type="file"]').first().setInputFiles({
    name,
    mimeType,
    buffer: bytes,
  });
  await within(to, to.getByRole("log").getByText(name).first().waitFor());
}
/** How many peer connections the page has made. */
const peerCount = (page) => page.evaluate(() => window.__peers.length);
/**
 * The room link through the door names the door operator's lookup server:
 * the browser reached that operator for the room, and the page's Join
 * agreed to its lookup. It is the first room link that opened on the page
 * since its `from`th peer connection: the guest's to the coordinator, or
 * the coordinator's to the guest. (A link's first try, while it looks at
 * its own candidates, names none and never opens. A later link to another
 * member is a repair, which tries first without any lookup and with it on
 * the retry; it is not checked here.)
 */
async function assertOperatorLookup(page, from, who) {
  const [link] = await page.evaluate(
    (from) =>
      window.__peers
        .slice(from)
        .filter(({ room }) => room)
        .map(({ ice }) => ice),
    from,
  );
  assert.ok(link, `${who}: a room link opened`);
  assert.ok(
    link.includes(LOOKUP),
    `${who}: the room link through the door names ${LOOKUP}, not ${JSON.stringify(link)}`,
  );
}

/** Nothing of a library's or a server's own words reached the page. */
function assertPlain(lines) {
  const internal = lines.filter((line) =>
    /WebRTC|data channel|blindRendezvous|Prototype|TypeError|fetch|undefined|\bnull\b/iu.test(
      line,
    ),
  );
  assert.deepEqual(internal, [], "The page showed internal text");
}

/** The room's words section, opened: it starts folded to one line. */
async function wordsSection(page) {
  const section = page.locator("details.room-words:visible").first();
  if (!(await section.isVisible())) {
    const invitations = page.getByRole("button", {
      name: /^(Room invitations|Invite to room)$/u,
    });
    const visibleInvitation = invitations.filter({ visible: true }).first();
    if (!(await visibleInvitation.isVisible()))
      await page
        .getByRole("button", { name: "Open room menu" })
        .filter({ visible: true })
        .first()
        .click();
    await visibleInvitation.click();
  }
  await within(page, section.waitFor());
  if (!(await section.evaluate((details) => details.open)))
    await section.locator("summary").click();
  return page.getByRole("group", { name: "Words and PIN" }).first();
}

/** Create a room from the home page, the switch as asked. */
async function create({ words }, page) {
  const maker = page ?? (await visitor());
  await maker.goto(origin);
  await maker.getByRole("link", { name: "Open rooms" }).click();
  await maker.waitForURL(origin + "/r/");
  const dialog = maker.getByRole("region", { name: "Start a private room" });
  const joinWords = maker.getByRole("combobox", { name: "Room words" });
  await joinWords.waitFor();
  assert.ok(
    (await joinWords.boundingBox()).y >
      (await button(dialog, "Create room").boundingBox()).y,
  );
  const toggle = dialog.getByRole("checkbox", {
    name: /join with words and a PIN/u,
  });
  assert.equal(await toggle.isChecked(), true, "New rooms offer words and PIN");
  await shot(maker, "create");
  await toggle.setChecked(words);
  await button(dialog, "Create room").click();
  await maker.waitForURL((url) => url.pathname === "/r/");
  const link = new URL(await copy(maker, "Copy link"));
  assert.ok(
    link.hash.startsWith("#invite="),
    "Shared URLs use the short invitation fragment",
  );
  await maker.waitForFunction(
    (fragment) => location.hash === fragment,
    link.hash,
  );
  let name, pin;
  if (words) {
    const panel = await wordsSection(maker);
    await within(
      maker,
      panel.getByLabel("Room words", { exact: true }).waitFor(),
    );
    name = (
      await panel.getByLabel("Room words", { exact: true }).innerText()
    ).trim();
    pin = (await panel.getByLabel("PIN", { exact: true }).innerText()).trim();
    // Two words and four, as the SDK generates and shows them.
    assert.match(name, /^[^\s-]+[\s-][^\s-]+$/u);
    assert.match(pin, /^[^\s-]+([\s-][^\s-]+){3}$/u);
  }
  await shot(maker, "room-link");
  return { maker, link, name, pin };
}

/** Open the link and Join; time Join to in the room. */
async function joinByLink(link, options = {}, page) {
  const guest = page ?? (await visitor(options));
  await guest.goto(origin + link.pathname + link.hash);
  await button(guest, "Join").waitFor();
  if (options.fastReload !== undefined) {
    const fast = guest.getByRole("checkbox", {
      name: /fast room reconnection/i,
    });
    assert.equal(await fast.isChecked(), true);
    await fast.setChecked(options.fastReload);
  }
  if (options.displayName) {
    const field = guest.getByLabel("Your display name (optional)");
    if (await field.isVisible()) await field.fill(options.displayName);
  }
  await shot(guest, options.stores === false ? "join-blocked" : "join");
  const started = Date.now();
  await button(guest, "Join").click();
  await inRoom(guest);
  return { guest, ms: Date.now() - started };
}

/** Type the words and the PIN on /r/; time Join to in the room. */
async function joinByWords(
  name,
  pin,
  { expectIn = true, page, hold = 0 } = {},
) {
  const guest = page ?? (await visitor({ hold }));
  if (page)
    // In the page, as the header's Rooms link goes.
    await guest.evaluate(() => {
      history.pushState(null, "", "/r/");
      dispatchEvent(new PopStateEvent("popstate"));
    });
  else await guest.goto(origin + "/r/");
  await guest.getByLabel(/^(Link or room name|Room words)$/).fill(name);
  await guest.getByLabel("Four-word PIN").fill(pin);
  await shot(guest, "words-form");
  const started = Date.now();
  await button(guest, "Join room").click();
  if (page) return { guest };
  await guest.waitForURL(origin + "/r/");
  if (!expectIn) return { guest };
  await inRoom(guest);
  return { guest, ms: Date.now() - started };
}

const allowTestCapture = async (participants) => {
  if (engine === webkit)
    await Promise.all(
      participants.map((p) =>
        p.context().grantPermissions(["camera", "microphone"], { origin }),
      ),
    );
  await Promise.all(
    participants.map((p) => p.evaluate(() => window.__watchCallCapture())),
  );
};
const captureStats = (page) =>
  page.evaluate(() =>
    (window.__callTracks ?? []).map((t) => [t.kind, t.readyState]),
  );
const media = (page, kind, old) =>
  page
    .waitForFunction(
      ({ kind, old }) => {
        const el = document.querySelector(
          kind === "video"
            ? 'video[aria-label^="Video from "]'
            : 'audio[aria-label^="Voice from "]',
        );
        if (
          !el ||
          (el.srcObject?.id ?? el.currentSrc) === old ||
          el.paused ||
          el.currentTime < 0.15 ||
          (kind === "video" &&
            (!el.videoWidth || !el.getVideoPlaybackQuality().totalVideoFrames))
        )
          return null;
        return {
          seconds: el.currentTime,
          frames:
            kind === "video"
              ? el.getVideoPlaybackQuality().totalVideoFrames
              : undefined,
        };
      },
      { kind, old },
      { timeout: 55_000 },
    )
    .then((v) => v.jsonValue());

const run = async (name, body) => {
  if (only && !only.includes(name)) return;
  const started = Date.now();
  await body();
  console.log(`ok ${tag} ${name} (${Date.now() - started} ms)`);
};

try {
  const { maker, link, name, pin } = await create({ words: true });

  if (stack)
    await run("offline-pickup", async () => {
      const room = await create({ words: false });
      const guest = await visitor();
      const device = guest.context();
      try {
        await guest.goto(origin + "/r/");
        const remember = guest.getByRole("checkbox", {
          name: /Remember rooms on this device/,
        });
        assert.equal(await remember.isChecked(), false);
        await remember.click();
        await guest
          .locator('section[aria-label="Saved rooms"] input:checked:enabled')
          .waitFor();
        await joinByLink(room.link, {}, guest);
        await say(room.maker, guest, "before the tab closed");
        await say(guest, room.maker, "ready to return");
        // Wait until both directions have installed their offline keys without
        // reading key material or assuming the key exchange finishes in a fixed time.
        await Promise.all(
          [room.maker, guest].map((page) =>
            within(
              page,
              page.waitForFunction(
                async () => {
                  const db = await new Promise((ok) => {
                    const r = indexedDB.open("p2party-private-group-reload");
                    r.onsuccess = () => ok(r.result);
                  });
                  const keys = await new Promise((ok) => {
                    const r = db
                      .transaction("data")
                      .objectStore("data")
                      .getAllKeys();
                    r.onsuccess = () => ok(r.result);
                  });
                  db.close();
                  return (
                    keys.filter((path) => path[1] === "offline-key").length ===
                    2
                  );
                },
                undefined,
                { timeout: 45_000 },
              ),
            ),
          ),
        );
        if (engine === chromium) {
          await button(guest, "Leave room").click();
          await button(guest, "Stay in room").click();
          await button(guest, "Leave room").click();
          await button(guest, "Save and close").click();
          await guest.getByRole("button", { name: /^Resume room / }).waitFor();
        }
        const gone = guest.waitForEvent("close");
        await guest.close({ runBeforeUnload: true });
        await gone;
        const posted = new Set();
        room.maker.on("response", (response) => {
          const url = new URL(response.url());
          if (
            url.pathname === "/service/text/v1" &&
            response.request().method() === "POST" &&
            response.status() === 204
          )
            posted.add(url.origin);
        });
        const text = "pick this up after the sender has gone";
        await room.maker.getByRole("textbox", { name: "Message" }).fill(text);
        await within(
          room.maker,
          button(room.maker, "Queue message").click({ timeout: 45_000 }),
        );
        await within(
          room.maker,
          room.maker
            .getByRole("log")
            .getByText("Stored for pickup", { exact: true })
            .waitFor({ timeout: 45_000 }),
        );
        assert.deepEqual(posted, new Set(STORES));
        await room.maker.context().close();

        const back = await device.newPage();
        const reads = new Set();
        const cleared = STORES.map((store) =>
          back.waitForResponse(
            (response) =>
              response.url() === store + "/service/text/v1/ack" &&
              response.request().method() === "POST" &&
              response.status() === 204,
            { timeout: 65_000 },
          ),
        );
        back.on("response", (response) => {
          const url = new URL(response.url());
          if (
            /^\/service\/text\/v1\/\d+$/.test(url.pathname) &&
            response.status() === 200
          )
            reads.add(url.origin);
        });
        await back.goto(origin + "/r/");
        const resume = back.getByRole("button", { name: /^Resume room / });
        await within(back, resume.waitFor({ timeout: 15_000 }));
        assert.equal(reads.size, 0);
        await resume.click();
        const log = back.getByRole("log");
        const received = log.getByText(text, { exact: true });
        await within(back, received.waitFor({ timeout: 45_000 }));
        await log
          .locator(".message-row")
          .filter({ has: back.getByText(text, { exact: true }) })
          .getByText("Unread", { exact: true })
          .waitFor({ timeout: 5_000 });
        assert.equal(
          await log.getByText("before the tab closed", { exact: true }).count(),
          1,
        );
        assert.equal(await received.count(), 1);
        assert.ok(reads.size > 0);
        await Promise.all(cleared);
        const remaining = await back.evaluate(
          (stores) =>
            Promise.all(
              stores.map(async (store) => {
                const r = await fetch(store + "/service/text/v1/0", {
                  cache: "no-store",
                  credentials: "omit",
                  referrerPolicy: "no-referrer",
                });
                return [r.status, (await r.arrayBuffer()).byteLength];
              }),
            ),
          STORES,
        );
        assert.deepEqual(
          remaining,
          STORES.map(() => [200, 0]),
        );
        assert.equal(
          await back.evaluate(() => window.__peers.some((p) => p.room)),
          false,
        );
        await shot(back, "offline-pickup");
      } finally {
        await device.close();
        await room.maker.context().close();
      }
    });

  await run("room-appearance", async () => {
    const page = await visitor();
    await page.goto(origin + "/r/");
    await page.getByRole("heading", { name: "Start a private room" }).waitFor();
    for (const scheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme: scheme });
      const navbar = page.getByRole("navigation", { name: "Site navigation" });
      const checkPalette = async (element) => {
        const [paper, ink] = await element.evaluate((node) => {
          const pixel = document.createElement("canvas").getContext("2d");
          const value = (color) => {
            pixel.fillStyle = color;
            pixel.fillRect(0, 0, 1, 1);
            return pixel.getImageData(0, 0, 1, 1).data[0];
          };
          const style = getComputedStyle(node);
          return [value(style.backgroundColor), value(style.color)];
        });
        assert.ok(
          scheme === "light"
            ? paper > 220 && ink < 100
            : paper < 60 && ink > 160,
          "The navigation surface and its text follow the selected theme",
        );
      };
      await checkPalette(navbar.locator(".."));
      await shot(page, "entry-" + scheme);
      if (width < 1024)
        await button(page, "Open room menu").filter({ visible: true }).click();
      const sidebar = page
        .locator("nav")
        .filter({ has: page.locator(".sidebar-tools") })
        .filter({ visible: true });
      await checkPalette(sidebar);
      const account = page
        .getByText("Manage on this device", { exact: true })
        .filter({ visible: true });
      await account.waitFor();
      if (width < 1024) {
        await button(page, "Close room menu").click({ trial: true });
        await shot(page, "drawer-" + scheme);
        await button(page, "Close room menu").click();
      }
    }
    await page.context().close();
  });

  await run("join-reliability", async () => {
    const trials = Number(process.env.JOIN_TRIALS ?? 10);
    assert.ok(Number.isInteger(trials) && trials > 0 && trials <= 100);
    const report = process.env.JOIN_REPORT;
    const secondary = await firefox.launch();
    const rows = [];
    try {
      for (let i = 0; i < trials; i++) {
        const path = ["blind", "link", "words", "blocked-stores"][i % 4];
        const engineName = i % 8 < 4 ? "chromium" : "firefox";
        const host = await visitor();
        const guest = await visitor({
          peerBrowser: engineName === "firefox" ? secondary : browser,
          stores: path !== "blocked-stores",
        });
        let started;
        let admitted;
        let phase = "create";
        const row = { trial: i + 1, path, guest: engineName };
        try {
          const room = await create({ words: true }, host);
          if (path === "blind") {
            // A successful delivery must have used the private introduction.
            await guest.routeWebSocket(/.*/, (ws) => ws.close());
          }
          phase = "open invitation";
          if (path === "words") {
            await guest.goto(origin + "/r/");
            await guest
              .getByLabel(/^(Link or room name|Room words)$/)
              .fill(room.name);
            await guest.getByLabel("Four-word PIN").fill(room.pin);
          } else {
            await guest.goto(origin + room.link.pathname + room.link.hash);
            await button(guest, "Join").waitFor();
            assert.equal(new URL(guest.url()).hash === room.link.hash, true);
          }
          phase = "admission";
          started = Date.now();
          await button(guest, path === "words" ? "Join room" : "Join").click();
          await inRoom(guest);
          admitted = Date.now() - started;
          phase = "guest to host";
          await say(guest, host, "Guest message " + i);
          phase = "host to guest";
          await say(host, guest, "Host reply " + i);
          Object.assign(row, {
            ok: true,
            admitted,
            twoWay: Date.now() - started,
          });
        } catch {
          Object.assign(row, {
            ok: false,
            phase,
            admitted,
            elapsed: started && Date.now() - started,
          });
        } finally {
          if (report) appendFileSync(report, JSON.stringify(row) + "\n");
          rows.push(row);
          await Promise.all([host.context().close(), guest.context().close()]);
        }
      }
    } finally {
      await secondary.close();
    }
    assert.equal(
      rows.filter((row) => row.ok).length,
      trials,
      "Every guest must deliver and receive a message",
    );
  });

  // The local Chromium and WebKit harnesses use synthetic devices. Verify decoded playback in
  // the actual room UI, and count calls to the browser capture API independently of that UI.
  if (stack)
    for (const padded of [false, true])
      await run(
        padded ? "room-calls-listener-padded" : "room-calls-listener",
        async () => {
          const room = await create(
            { words: true },
            crossBrowser
              ? await visitor({ peerBrowser: crossBrowser })
              : undefined,
          );
          const guest = await visitor();
          if (padded)
            await guest.addInitScript(() =>
              Object.defineProperty(globalThis, "RTCRtpScriptTransform", {
                value: undefined,
              }),
            );
          if (engine === webkit && !crossBrowser) {
            await guest.goto(origin + "/r/");
            await guest
              .getByLabel(/^(Link or room name|Room words)$/)
              .fill(room.name);
            await guest.getByLabel("Four-word PIN").fill(room.pin);
            await button(guest, "Join room").click();
            await inRoom(guest);
          } else await joinByLink(room.link, {}, guest);
          const people = [room.maker, guest];
          await allowTestCapture(people);
          for (const page of people) {
            const geometry = await page.evaluate(() => {
              const heading = document
                .querySelector(".room-heading")
                .getBoundingClientRect();
              const frame = document
                .querySelector(".composer-frame")
                .getBoundingClientRect();
              return [frame.left - heading.left, frame.right - heading.right];
            });
            assert(
              geometry.every((delta) => Math.abs(delta) <= 1),
              "Composer aligns with the room header",
            );
          }
          await button(room.maker, "Video call").click();
          await button(room.maker, "Voice call").click();
          const watch = guest.getByRole("button", { name: /^Watch ·/ });
          const listen = guest.getByRole("button", { name: /^Listen ·/ });
          await watch.waitFor();
          await listen.waitFor();
          const actions = guest.locator(".call-invitation-actions button");
          for (const scheme of ["light", "dark"]) {
            await guest.emulateMedia({ colorScheme: scheme });
            const [a, b] = await actions.evaluateAll((buttons) =>
              buttons.map((button) => {
                const { top, height, left, right } =
                  button.getBoundingClientRect();
                return {
                  top,
                  height,
                  left,
                  right,
                  color: getComputedStyle(button).color,
                  icon: !!button.querySelector('svg[aria-hidden="true"]'),
                };
              }),
            );
            assert(Math.abs(a.top - b.top) <= 1 && a.right <= b.left);
            assert(a.height >= 44 && b.height >= 44 && a.icon && b.icon);
            assert.notEqual(
              a.color,
              b.color,
              "Each medium has a distinct accent",
            );
          }
          assert.equal(await watch.getAttribute("aria-pressed"), "false");
          assert.equal(await listen.getAttribute("aria-pressed"), "false");
          for (const page of people) {
            assert.equal(
              await page.evaluate(() => window.__callIce.descriptions),
              0,
            );
            assert.equal(
              await page.evaluate(() => window.__callIce.candidates),
              0,
            );
          }
          await watch.click();
          assert.equal(
            await guest
              .getByRole("button", { name: /^Stop watching ·/ })
              .getAttribute("aria-pressed"),
            "true",
          );
          assert.equal(await listen.getAttribute("aria-pressed"), "false");
          await media(guest, "video");
          assert.equal(
            await guest.locator('audio[aria-label^="Voice from "]').count(),
            0,
          );
          await listen.click();
          await media(guest, "audio");
          await room.maker
            .getByRole("img", { name: /^1 of 1 playing your video/ })
            .waitFor();
          await room.maker
            .getByRole("img", { name: /^1 of 1 playing your audio/ })
            .waitFor();
          assert.equal(await guest.evaluate(() => window.__callCaptures), 0);
          assert.deepEqual(await captureStats(guest), []);
          for (const name of ["Voice call", "Video call"])
            assert.equal(
              await button(guest, name).getAttribute("aria-pressed"),
              "false",
            );
          await guest.getByRole("button", { name: /^Stop watching ·/ }).click();
          await guest
            .locator('video[aria-label^="Video from "]')
            .waitFor({ state: "detached" });
          await media(guest, "audio");
          await button(room.maker, "Voice call").click();
          await guest
            .getByRole("button", { name: /^Stop listening ·/ })
            .waitFor({ state: "detached" });
          await say(guest, room.maker, "Text after the one-way call");
          await Promise.all(people.map((page) => page.context().close()));
        },
      );

  if (stack)
    await run("room-calls", async () => {
      const room = await create(
        { words: true },
        crossBrowser ? await visitor({ peerBrowser: crossBrowser }) : undefined,
      );
      const maker = room.maker;
      const { guest } =
        engine === webkit && !crossBrowser
          ? await joinByWords(room.name, room.pin)
          : await joinByLink(room.link);
      const participants = [maker, guest];
      for (const p of participants) {
        for (const label of ["Voice call", "Video call"])
          assert.equal(
            await button(p, label).getAttribute("aria-pressed"),
            "false",
          );
        assert.equal(await p.evaluate(() => window.__callCaptures), 0);
        assert.deepEqual(await captureStats(p), []);
      }
      const callIce = () =>
        Promise.all(
          participants.map((p) => p.evaluate(() => ({ ...window.__callIce }))),
        );
      const noMediaIce = participants.map(() => ({
        descriptions: 0,
        candidates: 0,
        tracks: 0,
        transceivers: 0,
      }));
      const beforeToggleIce = await callIce();
      assert.deepEqual(beforeToggleIce, noMediaIce);
      const textConnections = await Promise.all(participants.map(peerCount));
      await allowTestCapture(participants);
      await button(maker, "Voice call").click();
      await maker.waitForFunction(() =>
        window.__callTracks.some(
          (t) => t.kind === "audio" && t.readyState === "live",
        ),
      );
      assert.deepEqual(await captureStats(guest), []);
      assert.deepEqual(await callIce(), noMediaIce);
      await button(guest, "Voice call").click();
      const audio = await Promise.all(
        participants.map((p) => media(p, "audio")),
      );
      await inspectVoiceStage(maker);
      for (const p of participants)
        assert.deepEqual(await captureStats(p), [["audio", "live"]]);
      await Promise.all(
        participants.map((p) => button(p, "Video call").click()),
      );
      const video = await Promise.all(
        participants.map((p) => media(p, "video")),
      );
      await inspectTwoPersonStage(maker);
      const negotiated = await Promise.all(
        participants.map((p) =>
          p.evaluate(() =>
            [
              ...document.querySelectorAll(
                'audio[aria-label^="Voice from "],video[aria-label^="Video from "]',
              ),
            ].every((e) => e.srcObject instanceof MediaStream),
          ),
        ),
      );
      const afterToggleIce = await callIce();
      const native = await Promise.all(
        participants.map((p) =>
          p.evaluate(() => typeof RTCRtpScriptTransform === "function"),
        ),
      );
      if (native.every(Boolean)) {
        assert(negotiated.every(Boolean), "Both browsers decode encrypted RTP");
        assert(afterToggleIce.every((s) => s.descriptions >= 4));
      } else assert.deepEqual(afterToggleIce, noMediaIce);
      const connections = await Promise.all(participants.map(peerCount));
      await button(guest, "Video call").click();
      await maker.waitForFunction(
        () => !document.querySelector('video[aria-label^="Video from "]'),
      );
      assert.deepEqual(await captureStats(guest), [
        ["audio", "live"],
        ["video", "ended"],
      ]);
      const before = await Promise.all(
        participants.map((p) =>
          p
            .locator('audio[aria-label^="Voice from "]')
            .evaluate((el) => el.srcObject?.id ?? el.currentSrc),
        ),
      );
      // Leave the negotiated peer-recovery channel available while ending the original room channel.
      await guest.waitForFunction(() =>
        window.__peers.some((p) => p.room && p.recovery?.readyState === "open"),
      );
      const callCut = Date.now();
      await guest.evaluate(() =>
        window.__peers
          .find((p) => p.room && p.channel.readyState === "open")
          .channel.close(),
      );
      const returned = await Promise.all(
        participants.map((p, i) => media(p, "audio", before[i])),
      );
      timings.push({
        path: "room channel loss to two-way audio",
        ms: Date.now() - callCut,
      });
      for (const p of participants) {
        assert.equal(
          await button(p, "Voice call").getAttribute("aria-pressed"),
          "true",
        );
      }
      await Promise.all(
        participants.map((p) => button(p, "Voice call").click()),
      );
      await button(maker, "Video call").click();
      for (const p of participants)
        assert((await captureStats(p)).every((t) => t[1] === "ended"));
      const afterReconnectIce = await callIce();
      if (negotiated.every(Boolean))
        assert(
          afterReconnectIce.every(
            (ice, i) => ice.descriptions > afterToggleIce[i].descriptions,
          ),
        );
      else assert.deepEqual(afterReconnectIce, noMediaIce);
      const evidence = {
        beforeToggleIce,
        afterReconnectIce,
        additionalCallConnections: connections.map(
          (n, i) => n - textConnections[i],
        ),
        initialCaptureRequests: 0,
        source: `${engine.name()} synthetic camera and microphone`,
        audio,
        video,
        afterRoomChannelReconnect: returned,
        allCaptureTracksEnded: true,
      };
      console.log("Room call playback", JSON.stringify(evidence));
      if (process.env.ROOM_CALL_REPORT)
        writeFileSync(
          process.env.ROOM_CALL_REPORT,
          JSON.stringify(evidence, null, 2) + "\n",
        );
      await Promise.all(participants.map((p) => p.context().close()));
    });

  if (stack)
    await run("room-calls-viewport", async () => {
      // iPhone Safari can withhold native fullscreen. Exercise the viewport
      // fallback in the room itself without depending on other participants.
      await maker.evaluate(() =>
        Object.defineProperty(document, "fullscreenEnabled", { value: false }),
      );
      await allowTestCapture([maker]);
      await button(maker, "Video call").click();
      const stage = maker.locator(".call-stage");
      const action = (name) => stage.getByRole("button", { name, exact: true });
      await action("Full screen call").click();
      await maker.waitForFunction(() => {
        const s = document.querySelector(".call-stage[data-expanded]");
        if (!s || document.fullscreenElement) return false;
        const r = s.getBoundingClientRect();
        return (
          Math.abs(r.width - innerWidth) < 2 &&
          Math.abs(r.height - innerHeight) < 2 &&
          s.contains(document.elementFromPoint(2, 2))
        );
      });
      await maker.keyboard.press("Escape");
      await action("Full screen call").waitFor();
      await action("Minimize call").click();
      assert.equal(await stage.locator(".call-stage-grid").isVisible(), false);
      await action("Restore call").click();
      assert.equal(await stage.locator(".call-stage-grid").isVisible(), true);
      await maker.setViewportSize({ width: 390, height: 365 });
      const brand = maker.locator(".room-short-toolbar .site-brand");
      await brand.waitFor({ state: "visible" });
      assert.equal(await brand.textContent(), "p2party");
      assert.equal(await brand.locator("img").isVisible(), true);
      await maker.waitForFunction(() => {
        const video = document.querySelector(
          'video[aria-label="Your camera preview"]',
        );
        return video?.srcObject
          ?.getVideoTracks()
          .some((track) => track.readyState === "live");
      });
      await button(maker, "Video call").click();
    });

  if (stack)
    await run("room-calls-media-fallback", async () => {
      const room = await create({ words: true });
      const { guest } = await joinByLink(room.link);
      const peers = [room.maker, guest];
      await allowTestCapture(peers);
      for (const p of peers) {
        await p.evaluate(() => {
          const proto = RTCPeerConnection.prototype;
          const original = proto.setLocalDescription;
          window.__rejectedMedia = 0;
          proto.setLocalDescription = function (description) {
            if (/^m=(audio|video) /m.test(description?.sdp ?? "")) {
              window.__rejectedMedia++;
              return Promise.reject(
                new DOMException(
                  "Test media route unavailable",
                  "OperationError",
                ),
              );
            }
            return original.apply(this, arguments);
          };
        });
      }
      for (const label of ["Voice call", "Video call"])
        await Promise.all(peers.map((p) => button(p, label).click()));
      for (const p of peers) {
        for (const kind of ["audio", "video"]) await media(p, kind);
        assert(
          await p
            .locator(".call-peer audio,.call-peer video")
            .evaluateAll(
              (els) =>
                els.length === 2 &&
                els.every(
                  (el) => !el.srcObject && el.currentSrc.startsWith("blob:"),
                ),
            ),
        );
      }
      assert(
        (
          await Promise.all(
            peers.map((p) => p.evaluate(() => window.__rejectedMedia)),
          )
        ).some((n) => n > 0),
      );
      await say(
        room.maker,
        guest,
        "Chat still works during the media fallback.",
      );
      await say(guest, room.maker, "Audio and video are back.");
      await Promise.all(peers.map((p) => p.context().close()));
    });

  if (stack)
    await run("room-calls-five", async () => {
      const room = await create({ words: true });
      const people = [room.maker];
      for (let n = 1; n <= 4; n++) {
        const { guest } = await joinByLink(room.link, {
          displayName: `Camera ${n}`,
        });
        people.push(guest);
        await members(room.maker, n + 1);
      }
      const viewers = [
        {
          host: room.maker,
          recipient: people[1],
          viewport: { width: 1280, height: 800 },
        },
        {
          host: people[1],
          recipient: room.maker,
          viewport: { width: 390, height: 700 },
        },
      ];
      for (const { host, viewport } of viewers)
        await host.setViewportSize(viewport);
      await allowTestCapture(people);
      for (const p of people) await button(p, "Video call").click();
      for (const { host } of viewers) await button(host, "Voice call").click();
      for (const { host, recipient, viewport } of viewers) {
        await media(host, "audio");
        await host.waitForFunction(
          () => {
            const players = [...document.querySelectorAll(".call-stage video")];
            return (
              players.length === 5 &&
              players.every(
                (v) => !v.paused && v.videoWidth && v.currentTime > 0,
              )
            );
          },
          null,
          { timeout: 90000 },
        );
        const stage = host.locator(".call-stage");
        const action = (name) =>
          stage.getByRole("button", { name, exact: true });
        const grid = stage.locator(".call-stage-grid");
        const bounds = await grid.evaluate((el) => {
          el.scrollTop = el.scrollHeight;
          el.scrollLeft = el.scrollWidth;
          const tile = el.lastElementChild.getBoundingClientRect();
          const box = el.getBoundingClientRect();
          return {
            reachable:
              tile.right > box.left &&
              tile.left < box.right &&
              tile.bottom <= box.bottom + 2,
            overflow: document.documentElement.scrollWidth > innerWidth,
          };
        });
        assert.deepEqual(bounds, { reachable: true, overflow: false });
        await action("Full screen call").click();
        await host.waitForFunction(() => {
          const stage = document.querySelector(".call-stage[data-expanded]");
          if (!stage) return false;
          const r = stage.getBoundingClientRect();
          return (
            Math.abs(r.top) < 2 &&
            Math.abs(r.left) < 2 &&
            Math.abs(r.width - innerWidth) < 2 &&
            Math.abs(r.height - innerHeight) < 2 &&
            stage.contains(document.elementFromPoint(2, 2))
          );
        });
        await action("Minimize call").click();
        await action("Restore call").waitFor();
        assert.equal(await grid.isVisible(), false);
        const before = await host
          .locator(".call-stage audio")
          .first()
          .evaluate((el) => el.currentTime);
        await host.waitForFunction(
          (before) =>
            document.querySelector(".call-stage audio").currentTime >
            before + 0.1,
          before,
        );
        await say(
          host,
          recipient,
          `Chat with minimized gallery ${viewport.width}`,
        );
        await action("Restore call").click();
        assert.equal(await stage.locator("video").count(), 5);
        assert.equal(
          (await captureStats(host)).filter(([, state]) => state === "live")
            .length,
          2,
        );
        await action("Full screen call").click();
        await host.keyboard.press("Escape");
        await action("Full screen call").waitFor();
        await host.waitForFunction(() => !document.fullscreenElement);
      }
      await Promise.all(people.map((p) => p.context().close()));
    });

  if (stack)
    await run("room-calls-forwarded", async () => {
      const room = await create({ words: true });
      await blockRoomBeforeArrival(room.maker);
      const guests = [await visitor(), await visitor()];
      for (const p of guests)
        await p.addInitScript(() =>
          localStorage.setItem(
            "p2party.private-group.connections.v1",
            "inviter",
          ),
        );
      await joinByLink(room.link, { displayName: "Mira" }, guests[0]);
      await guests[1].goto(origin + "/r/");
      await joinByWords(room.name, room.pin, {
        page: guests[1],
        expectIn: false,
      });
      await inRoom(guests[1]);
      await members(room.maker, 3);
      await say(
        guests[0],
        guests[1],
        "Everyone made it. I’m ready when you are.",
      );
      const graph = () =>
        Promise.all(
          [room.maker, ...guests].map((p) =>
            p.evaluate(
              () =>
                window.__peers.filter(
                  (e) => e.room && e.channel?.readyState === "open",
                ).length,
            ),
          ),
        );
      assert.deepEqual(await graph(), [2, 1, 1]);
      await allowTestCapture([room.maker, ...guests]);
      await inspectIdlePanel([room.maker, ...guests]);
      await watchCallEncoders([room.maker, ...guests]);
      for (const label of ["Voice call", "Video call"])
        await Promise.all(guests.map((p) => button(p, label).click()));
      const audio = await Promise.all(guests.map((p) => media(p, "audio"))),
        video = await Promise.all(guests.map((p) => media(p, "video")));
      const degrees = await graph();
      assert.deepEqual(degrees, [2, 1, 1]);
      assert.deepEqual(await captureStats(room.maker), []);
      assert.equal(
        await room.maker
          .locator(
            'video[aria-label^="Video from "],audio[aria-label^="Voice from "]',
          )
          .count(),
        0,
      );
      // The guests are exchanging padded media through the host. The host
      // has not opted in and the guests have no direct link to each other.
      for (const p of [room.maker, ...guests]) {
        assert.deepEqual(await p.evaluate(() => window.__callIce), {
          descriptions: 0,
          candidates: 0,
          tracks: 0,
          transceivers: 0,
        });
      }
      await button(room.maker, "Voice call").click();
      await restoreRoomAudio(room.maker, guests);
      const conference = await Promise.all(
        [room.maker, ...guests].map((p) =>
          p
            .waitForFunction(
              () => {
                const playing = [
                  ...document.querySelectorAll(
                    'audio[aria-label^="Voice from "]',
                  ),
                ].filter((a) => !a.paused && a.currentTime > 0.15);
                return playing.length === 2 ? playing.length : null;
              },
              null,
              { timeout: 45_000 },
            )
            .then((v) => v.jsonValue()),
        ),
      );
      assert.deepEqual(await graph(), degrees);
      const incomingPlayback = await exerciseIncomingSettings(
        room.maker,
        guests,
        say,
      );
      assert.deepEqual(await graph(), degrees);
      const evidence = {
        browser: engine.name(),
        viewport: { width, height },
        paths: ["private link introduction", "server words and PIN"],
        webRTCLinksPerMember: degrees,
        coordinatorCaptureRequests: 0,
        coordinatorPlayersBeforeOptIn: 0,
        voiceStreamsPerMemberAfterAllThreeOptedIn: conference,
        incomingPlayback,
        audio,
        video,
      };
      console.log("Forwarded room call", JSON.stringify(evidence));
      if (process.env.ROOM_CALL_ROUTED_REPORT)
        writeFileSync(
          process.env.ROOM_CALL_ROUTED_REPORT,
          JSON.stringify(evidence, null, 2) + "\n",
        );
      for (const p of [...guests, room.maker]) await p.context().close();
    });

  await run("room-identity", async () => {
    const page = await visitor();
    try {
      for (const hash of ["#chat-identity", "#restore-room-identity"]) {
        await page.goto(origin + "/r/" + hash);
        const dialog = page.getByRole("dialog");
        await dialog.getByRole("heading").waitFor();
        assert.equal(
          await dialog.count(),
          1,
          "Only one identity dialog is mounted",
        );
        assert.equal(
          await page.getByText("This invitation could not be read.").count(),
          0,
        );
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "detached" });
        await page.waitForURL(origin + "/r/");
        await page
          .getByRole("heading", { name: "Start a private room" })
          .waitFor();
      }
      if (width < 1024)
        await button(page, "Open room menu").filter({ visible: true }).click();
      const tools = page.locator(".sidebar-tools").filter({ visible: true });
      await tools.locator("summary").click();
      await tools.getByRole("button", { name: /^Account/ }).click();
      await page.getByRole("menuitem", { name: "Restore account" }).click();
      const restore = page.getByRole("dialog", { name: "Restore account" });
      await restore.getByRole("heading", { name: "Restore account" }).waitFor();
      await shot(page, "room-identity");
      await page.keyboard.press("Escape");
      await restore.waitFor({ state: "detached" });
      assert.equal(new URL(page.url()).hash, "");
      await page.evaluate(() => {
        history.pushState(null, "", "/rooms/");
        dispatchEvent(new PopStateEvent("popstate"));
      });
      await page.getByRole("heading", { name: "Page not found" }).waitFor();
    } finally {
      await page.context().close();
    }
  });

  await run("room-link", async () => {
    const shared = await create({ words: false });
    const removed = await visitor();
    await removed.goto(origin + "/r/");
    await removed
      .getByRole("heading", { name: "Start a private room" })
      .waitFor();
    await removed.evaluate((hash) => {
      history.pushState(null, "", "/rooms/" + hash);
      dispatchEvent(new PopStateEvent("popstate"));
    }, shared.link.hash);
    await removed.getByRole("heading", { name: "Page not found" }).waitFor();
    assert.equal(new URL(removed.url()).pathname, "/rooms/");
    await removed.context().close();
    const guest = await visitor();
    await guest.goto(origin + "/r/#invite=incomplete");
    await guest.getByRole("heading", { name: "Join a room" }).waitFor();
    await guest.getByLabel("Four-word PIN").waitFor();
    await guest
      .getByRole("combobox", { name: "Link or room name" })
      .fill(shared.link.href);
    await button(guest, "Join room").click();
    await button(guest, "Join").click();
    await inRoom(guest);
    await say(guest, shared.maker, "joined using the shared URL");
    await Promise.all([
      guest.context().close(),
      shared.maker.context().close(),
    ]);
  });

  await run("server-receipt", async () => {
    const shared = await create({ words: true });
    const { guest } = await joinByLink(shared.link);
    const lines = async (page, shotName) => {
      if (width < 1024)
        await button(page, "Open room menu").filter({ visible: true }).click();
      const server = page
        .locator(".sidebar-connection-info")
        .filter({ visible: true });
      // Closed until asked for: the room's menu keeps its place.
      assert.equal(await server.evaluate((node) => node.open), false);
      await server.locator("summary").click();
      const receipt = server.locator(".server-receipt");
      await receipt.waitFor();
      await receipt.scrollIntoViewIfNeeded();
      await shot(page, shotName);
      const rows = await receipt.locator("dl > div").evaluateAll((nodes) =>
        nodes.map((node) => ({
          who: [...node.querySelectorAll("dt")].map((dt) => dt.textContent),
          sees: node.querySelector("dd")?.textContent ?? "",
        })),
      );
      const overflow = await receipt.evaluate(
        (node) => node.scrollWidth > node.clientWidth + 1,
      );
      assert.equal(overflow, false, "The receipt fits its sidebar");
      if (width < 1024) await button(page, "Close room menu").click();
      return rows;
    };
    for (const [page, who] of [
      [shared.maker, "The host"],
      [guest, "The guest"],
    ]) {
      const rows = await lines(page, "receipt-" + who.slice(4));
      const names = rows.flatMap((row) => row.who);
      assert.deepEqual(
        rows[0].who,
        [new URL(origin).host],
        who + " names the site",
      );
      assert.ok(
        names.includes("validator-1.p2party.com") &&
          names.includes("validator-2.p2party.com"),
        who + " names both introduction servers",
      );
      assert.ok(
        rows.some((row) => /joins with the words/u.test(row.sees)),
        who + " names the signaling service, words being in use",
      );
      assert.ok(
        names.includes("Members you are linked to"),
        who + " names the members it is linked to",
      );
      assert.ok(
        !names.some((name) => /relay/iu.test(name)),
        who + " names no relay on a direct link",
      );
    }
    await Promise.all([
      guest.context().close(),
      shared.maker.context().close(),
    ]);
  });

  await run("say-the-words", async () => {
    const shared = await create({ words: false });
    const { guest } = await joinByLink(shared.link);
    await members(shared.maker, 2);
    await members(guest, 2);
    const others = (page) =>
      page
        .locator('ul[aria-label="Room members"]')
        .filter({ visible: true })
        .locator("li")
        .filter({ hasNotText: " · You" });
    const verify = (page) =>
      others(page).getByRole("button", { name: /^Verify / });
    const strays = [];
    // The row as it was before anyone asked for the words.
    const rowBefore = async (page) =>
      others(page).evaluate((node) => {
        const { height } = node.getBoundingClientRect();
        return { height, text: node.textContent };
      });
    const wordsOf = async (page, shotName) => {
      const closed = await rowBefore(page);
      const toggle = verify(page);
      assert.equal(await toggle.getAttribute("aria-expanded"), "false");
      await toggle.click();
      const panel = others(page).locator("[data-say-words]");
      await panel.waitFor();
      await page.waitForFunction(
        () => document.querySelector("[data-say-words]")?.dataset.sayWords,
      );
      await panel.scrollIntoViewIfNeeded();
      const words = await panel.getAttribute("data-say-words");
      assert.equal(words.split(" ").length, 8, "Eight words");
      const fits = await panel.evaluate(
        (node) => node.scrollWidth <= node.clientWidth + 1,
      );
      assert.ok(fits, "The words fit their panel");
      const layout = await panel.evaluate((node) => {
        const box = node.getBoundingClientRect();
        const icon = node
          .closest("ul")
          .parentElement.querySelector("svg")
          .getBoundingClientRect();
        const phrase = node.querySelector("p");
        const original = phrase.textContent;
        const wordsHeight = phrase.getBoundingClientRect().height;
        phrase.textContent = Array(8).fill("abstract").join(" ");
        const longestHeight = phrase.getBoundingClientRect().height;
        const longestFits = phrase.scrollWidth <= phrase.clientWidth + 1;
        phrase.textContent = original;
        return {
          // The panel starts where the room menu's icons do.
          offset: Math.abs(box.left - icon.left),
          words: wordsHeight,
          longestHeight,
          longestFits,
          height: box.height,
        };
      });
      assert.ok(layout.offset <= 1, "The words line up with the menu's icons");
      assert.ok(
        layout.words <= 54 && layout.longestHeight <= 54 && layout.longestFits,
        "Even eight longest dictionary words fit without overflow in at most three lines",
      );
      assert.ok(layout.height <= 128, "The panel keeps to what it says");
      for (const scheme of ["light", "dark"]) {
        // A hover tint is not the button's own colour.
        await page.mouse.move(width - 4, height / 2);
        await page.emulateMedia({ colorScheme: scheme });
        strays.push(...(await strayGreys(page, `${scheme} words`)));
        await shot(page, `${shotName}-${scheme}`);
      }
      await page.emulateMedia({ colorScheme: null });
      await toggle.click();
      await panel.waitFor({ state: "detached" });
      assert.deepEqual(
        await rowBefore(page),
        closed,
        "Closing the words puts the row back",
      );
      return words;
    };
    const both = [];
    for (const [page, who] of [
      [shared.maker, "host"],
      [guest, "guest"],
    ]) {
      if (width < 1024)
        await button(page, "Open room menu").filter({ visible: true }).click();
      both.push(await wordsOf(page, "words-" + who));
      if (width < 1024) await button(page, "Close room menu").click();
    }
    assert.equal(both[0], both[1], "Both read the same words");
    assert.deepEqual(
      strays,
      [],
      "The words are white or black, in both themes",
    );
    await Promise.all([
      guest.context().close(),
      shared.maker.context().close(),
    ]);
  });

  await run("surface-palette", async () => {
    const shared = await create({ words: false });
    const entry = await visitor();
    await entry.goto(origin + "/r/");
    await entry
      .getByRole("heading", { name: "Start a private room" })
      .waitFor();
    const strays = [];
    // A view in both themes, and on a phone with its menu open as well.
    const scan = async (page, view) => {
      for (const scheme of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme: scheme });
        strays.push(...(await strayGreys(page, `${scheme} ${view}`)));
        await shot(page, `surfaces-${view}-${scheme}`);
        if (width >= 1024) continue;
        await button(page, "Open room menu").filter({ visible: true }).click();
        await button(page, "Close room menu").click({ trial: true });
        strays.push(...(await strayGreys(page, `${scheme} ${view} menu`)));
        await shot(page, `surfaces-${view}-menu-${scheme}`);
        await button(page, "Close room menu").click();
        // The drawer slides out; scan the next view once it is gone.
        await button(page, "Close room menu").waitFor({ state: "detached" });
      }
    };
    await scan(entry, "entry");
    await scan(shared.maker, "waiting");
    const { guest } = await joinByLink(shared.link);
    await say(shared.maker, guest, "a message from the host");
    await say(guest, shared.maker, "a message from the guest");
    await scan(shared.maker, "host");
    await scan(guest, "guest");
    assert.deepEqual(
      strays,
      [],
      "Every surface of the room is white or black, in both themes",
    );
    await Promise.all([
      entry.context().close(),
      guest.context().close(),
      shared.maker.context().close(),
    ]);
  });

  await run("navigate-away-host", async () => {
    const room = await create({ words: true });
    const guest = await visitor();
    try {
      await guest.goto(room.link.href);
      await button(guest, "Join").waitFor();
      await guest.reload();
      await button(guest, "Join").waitFor();
      assert.equal(new URL(guest.url()).hash === room.link.hash, true);
      await button(guest, "Join").click();
      await inRoom(guest);
      await room.maker.bringToFront();
      await say(guest, room.maker, "Hello before browsing");
      for (const back of [true, false]) {
        await visitProtocol(room.maker, back, guest);
        await members(guest, 2);
        await members(room.maker, 2);
        await room.maker
          .getByRole("log")
          .getByText("Hello before browsing", { exact: true })
          .waitFor();
        await say(room.maker, guest, back ? "Back in the room" : "Via Rooms");
      }
      await button(room.maker, "Leave room").click();
      await button(room.maker, "Leave and clear").click();
      await members(guest, 1);
      await guest.getByText("You are the host", { exact: true }).waitFor();
      await button(room.maker, "Create room").waitFor();
    } finally {
      await Promise.all([
        guest.context().close(),
        room.maker.context().close(),
      ]);
    }
  });
  await run("manual-room-code", async () => {
    const shared = await create({ words: true });
    const host = shared.maker;
    const legacy = process.env.ROOM_LEGACY_CHROMIUM
      ? await chromium.launch({
          ...launchOptions,
          executablePath: process.env.ROOM_LEGACY_CHROMIUM,
        })
      : undefined;
    const guest = await visitor({
      stores: false,
      peerBrowser: legacy ?? browser,
    });
    const operatorRequests = [];
    await guest.context().routeWebSocket(/.*/, (ws) => {
      operatorRequests.push("WebSocket");
      ws.close();
    });
    guest.on("request", (request) => {
      if (
        /^\/(?:service|p2party\/prototype-v2)\//.test(
          new URL(request.url()).pathname,
        )
      )
        operatorRequests.push("operator request");
    });
    try {
      await button(host, "Create a room code").click();
      const cancelled = await copy(host, "Copy room code");
      await button(host, "Cancel room code").click();
      assert.equal(await copy(host, "Copy link"), shared.link.href);
      await button(host, "Create a room code").click();
      const code = await copy(host, "Copy room code");
      assert.notEqual(code, cancelled);
      assert.equal(new URL(code).pathname, "/r/");
      await guest.goto(origin + "/r/#invite=incomplete");
      await guest
        .getByRole("combobox", { name: "Link or room name" })
        .fill(code);
      await button(guest, "Join room").click();
      await button(guest, "Join").waitFor();
      assert.equal(await peerCount(guest), 0);
      await button(guest, "Join").click();
      const reply = await copy(guest, "Copy reply");
      await host.getByLabel("Guest reply", { exact: true }).fill("incomplete");
      await button(host, "Admit guest").click();
      await host.getByText(/Use the complete reply/).waitFor();
      await host.getByLabel("Guest reply", { exact: true }).fill(reply);
      await button(host, "Admit guest").click();
      await members(host, 2);
      await inRoom(guest);
      await say(host, guest, "From the original host");
      await say(guest, host, "Admitted by room code");
      assert.equal(host.url(), shared.link.href);
      assert.deepEqual(operatorRequests, []);
      const next = await joinByLink(shared.link);
      await say(next.guest, host, "Joined with the original link");
      await members(host, 3);
      await next.guest.context().close();
    } finally {
      await guest.context().close();
      await host.context().close();
      await legacy?.close();
    }
  });

  if (process.env.ROOM_LEGACY_CHROMIUM)
    await run("legacy-room-link", async () => {
      const shared = await create({ words: true });
      const legacy = await chromium.launch({
        ...launchOptions,
        executablePath: process.env.ROOM_LEGACY_CHROMIUM,
      });
      try {
        const { guest } = await joinByLink(
          shared.link,
          {},
          await visitor({ peerBrowser: legacy }),
        );
        await say(guest, shared.maker, "Joined from an older browser");
        await say(shared.maker, guest, "Received on the older browser");
        const byWords = await visitor({ peerBrowser: legacy });
        await byWords.goto(origin + "/r/");
        await joinByWords(shared.name, shared.pin, { page: byWords });
        await inRoom(byWords);
        await say(
          byWords,
          shared.maker,
          "Joined by words from an older browser",
        );
      } finally {
        await legacy.close();
        await shared.maker.context().close();
      }
    });

  await run("link-stores", async () => {
    const { guest, ms } = await joinByLink(link);
    timings.push({ path: "link through the stores", ms });
    await members(maker, 2);
    await say(guest, maker, "hello from the link");
    await say(maker, guest, "hello back");
    const bytes = Buffer.from(createHash("sha512").update("a").digest());
    await sendFile(guest, maker, "from-guest.bin", bytes);
    await sendFile(maker, guest, "from-maker.bin", bytes);
    await shot(guest, "in-room");
    assertPlain(await shown(guest));
  });

  await run("link-door", async () => {
    const makerFrom = await peerCount(maker);
    const { guest, ms } = await joinByLink(link, { stores: false });
    timings.push({ path: "link with the stores blocked", ms });
    await say(guest, maker, "hello through the backup way");
    await assertOperatorLookup(guest, 0, "The guest");
    await assertOperatorLookup(maker, makerFrom, "The maker");
    assertPlain(await shown(guest));
  });

  /** A member who came in by the words and did not turn them on. */
  let wordsMember;
  await run("words", async () => {
    const makerFrom = await peerCount(maker);
    const { guest, ms } = await joinByWords(name, pin);
    wordsMember = guest;
    timings.push({ path: "words and PIN", ms });
    await say(guest, maker, "hello by the words");
    await guest.waitForFunction(() => location.hash.length > 1);
    assert.ok(
      new URL(maker.url()).hash === link.hash,
      "Admission keeps the host address",
    );
    await assertOperatorLookup(guest, 0, "The guest");
    await assertOperatorLookup(maker, makerFrom, "The maker");
    await shot(guest, "in-room-words");
    assertPlain(await shown(guest));
  });

  await run("words-reload", async () => {
    // Everything the room sends arrives 4 s late, so the reload lands while
    // the room is still confirming this guest.
    const size = await maker
      .locator('ul[aria-label="Room members"] li')
      .count();
    const { guest } = await joinByWords(name, pin, {
      expectIn: false,
      hold: 4000,
    });
    await within(
      guest,
      guest
        .getByText(/Finding the room|Checking the PIN…|confirming you…/u)
        .first()
        .waitFor(),
    );
    const started = Date.now();
    await guest.reload();
    await inRoom(guest);
    timings.push({
      path: "words, reload during the join",
      ms: Date.now() - started,
    });
    await members(maker, size + 1);
    await say(guest, maker, "back after a reload during the join");
  });

  await run("wrong-pin", async () => {
    const words = pin.split(/[\s-]+/u);
    const wrong = [...words.slice(0, 3), words[0]].join(" ");
    const { guest } = await joinByWords(name, wrong, { expectIn: false });
    const end = guest.getByText(
      "Nobody let you in. Check the words and PIN, then try again.",
      { exact: true },
    );
    await within(guest, end.waitFor({ timeout: 120_000 }));
    await button(guest, "Try again").waitFor();
    assert.equal(
      await guest.getByText(/keeps trying/u).count(),
      0,
      "The end state does not say the page keeps trying",
    );
    await shot(guest, "wrong-pin");
  });

  await run("switch-off", async () => {
    // A member who did not turn the words on turns them off: anyone may.
    const member = wordsMember ?? (await joinByWords(name, pin)).guest;
    const words = await wordsSection(member);
    const toggle = words.getByRole("checkbox", {
      name: /join with words and a PIN/u,
    });
    assert.equal(await toggle.isEnabled(), true, "Anyone can turn it off");
    await shot(member, "words-member-on");
    // The switch shows the room's state, which changes once the room agrees.
    await toggle.click();
    await within(
      member,
      words
        .getByLabel("Room words", { exact: true })
        .waitFor({ state: "detached" }),
    );
    // Now only the person managing invitations can turn them on again.
    await within(
      member,
      words
        .getByText("Only the person managing invitations can turn it on.")
        .waitFor(),
    );
    assert.equal(await toggle.isDisabled(), true);
    await shot(member, "words-member-off");
    const { guest } = await joinByWords(name, pin, { expectIn: false });
    await within(
      guest,
      guest
        .getByText(/is online|keeps trying|didn’t connect/u)
        .first()
        .waitFor(),
    );
    await shot(guest, "words-off");
    assert.equal(
      await guest.getByRole("textbox", { name: "Message" }).count(),
      0,
    );
  });

  await run("leave-to-join", async () => {
    const member = await joinByLink(link);
    const size = await maker
      .locator('ul[aria-label="Room members"] li')
      .count();
    const other = await create({ words: true });
    await visitProtocol(member.guest, false);
    await members(maker, size);
    await say(member.guest, maker, "Still here after reading Protocol");
    await button(member.guest, "Leave room").click();
    await button(member.guest, "Leave and clear").click();
    await members(maker, size - 1);
    await member.guest
      .getByLabel(/^(Link or room name|Room words)$/)
      .fill(other.name);
    await member.guest.getByLabel("Four-word PIN").fill(other.pin);
    await button(member.guest, "Join room").click();
    await inRoom(member.guest);
    await members(maker, size - 1);
    await say(member.guest, other.maker, "hello from the next room");
    // The tab's reload record is the new room's.
    await member.guest.reload();
    await inRoom(member.guest);
    await say(member.guest, other.maker, "still in the next room");
  });

  await run("revoked-address", async () => {
    const room = await create({ words: false });
    await button(room.maker, "Revoke link").click();
    await room.maker.waitForFunction(() =>
      /^#room=[0-9a-f]{32}$/.test(location.hash),
    );
    const localAddress = room.maker.url();
    await room.maker.reload();
    await button(room.maker, "Leave room").waitFor();
    assert.ok(
      room.maker.url() === localAddress,
      "Revocation preserves the member’s tab address on refresh",
    );
    const freshTab = await room.maker.context().newPage();
    await freshTab.goto(localAddress);
    await freshTab
      .getByRole("heading", { name: "Join with words and PIN" })
      .waitFor();
    assert.equal(
      await button(freshTab, "Leave room").count(),
      0,
      "A local address cannot admit a visitor",
    );
    await room.maker.context().close();
  });

  await run("two-room-alerts", async () => {
    const a = await create({ words: false });
    const b = await create({ words: false }, await a.maker.context().newPage());
    const { guest: first } = await joinByLink(a.link);
    const { guest: other } = await joinByLink(
      b.link,
      {},
      await first.context().newPage(),
    );
    try {
      for (const page of [first, other]) {
        await page.evaluate(() => {
          Object.defineProperty(document, "hidden", {
            configurable: true,
            value: true,
          });
        });
      }
      await Promise.all([
        say(a.maker, first, "first room only"),
        say(b.maker, other, "second room only"),
      ]);
      await say(b.maker, other, "second message");
      for (const [page, count] of [
        [first, 1],
        [other, 2],
      ]) {
        await page.evaluate(() => {
          delete document.hidden;
        });
        assert.equal(
          await page
            .getByRole("log")
            .getByText("Unread", { exact: true })
            .count(),
          count,
        );
        assert.ok((await page.title()).startsWith("(" + count + ") "));
      }
      await button(first, "Mark as read").click();
      await button(first, "Mark as read").waitFor({ state: "hidden" });
      await button(other, "2 unread messages").click();
      assert.equal(
        await other
          .getByRole("log")
          .getByText("Unread", { exact: true })
          .count(),
        2,
      );
      await other.reload();
      await inRoom(other);
      await button(other, "2 unread messages").waitFor();
      assert.equal(
        await first
          .getByRole("log")
          .getByText("Unread", { exact: true })
          .count(),
        0,
      );
      await say(other, b.maker, "reply to second room");
      await button(other, "Mark as read").waitFor({ state: "hidden" });
    } finally {
      await Promise.all([first.context().close(), a.maker.context().close()]);
    }
  });
  await run("two-rooms", async () => {
    // Two tab-local seats share an origin, IndexedDB and a browser profile.
    // Both founders also host from two tabs in the same profile.
    const a = await create({ words: false });
    const b = await create({ words: false }, await a.maker.context().newPage());
    assert.notEqual(
      a.link.hash,
      b.link.hash,
      "Each room has its own invitation",
    );
    const { guest: sharedA } = await joinByLink(a.link);
    const sharedB = await sharedA.context().newPage();
    await joinByLink(b.link, {}, sharedB);
    const verifyAddresses = async () => {
      for (const [page, room] of [
        [a.maker, a],
        [b.maker, b],
        [sharedA, a],
        [sharedB, b],
      ])
        assert.ok(
          new URL(page.url()).hash === room.link.hash,
          "The tab keeps its own room address",
        );
    };
    await verifyAddresses();
    const rooms = [
      {
        peer: a.maker,
        shared: sharedA,
        mark: "room-a-only",
        other: "room-b-only",
        byte: 65,
      },
      {
        peer: b.maker,
        shared: sharedB,
        mark: "room-b-only",
        other: "room-a-only",
        byte: 83,
      },
    ];
    const verifyIsolation = async () => {
      await Promise.all(
        rooms.map(async ({ peer, shared, mark, other }) => {
          for (const page of [peer, shared]) {
            await members(page, 2);
            const log = page.getByRole("log");
            for (const name of [filename, `${mark}-reply.txt`])
              assert.equal(
                await log.getByRole("button").filter({ hasText: name }).count(),
                1,
                "A file appeared twice or in the wrong room",
              );
            for (const direction of ["from member", "from peer"])
              assert.equal(
                await log
                  .getByText(`${mark} ${direction}`, { exact: true })
                  .count(),
                1,
              );
            assert.ok(
              !(await log.innerText()).includes(other),
              "The other room reached this transcript",
            );
            assert.ok(
              !(await shown(page)).some((line) => line.includes(other)),
              "The other room appeared before the check",
            );
          }
        }),
      );
    };
    const file = (byte) => Buffer.alloc(65537, byte);
    const verifyDownload = async (page, name, byte) => {
      const card = page
        .getByRole("log")
        .getByRole("button")
        .filter({ hasText: name });
      assert.equal(await card.count(), 1, "One copy of the expected file");
      assert.equal(
        await downloadHash(page, name),
        createHash("sha512").update(file(byte)).digest("hex"),
        "The downloaded bytes belong to this room",
      );
    };
    await Promise.all(
      rooms.flatMap(({ peer, shared, mark }) => [
        say(shared, peer, `${mark} from member`),
        say(peer, shared, `${mark} from peer`),
      ]),
    );
    const filename = "same-name.txt";
    await Promise.all(
      rooms.flatMap(({ peer, shared, mark, byte }) => [
        sendFile(shared, peer, filename, file(byte), "text/plain"),
        sendFile(
          peer,
          shared,
          `${mark}-reply.txt`,
          file(byte + 1),
          "text/plain",
        ),
      ]),
    );
    for (const { peer, shared, mark, byte } of rooms) {
      await verifyDownload(peer, filename, byte);
      await verifyDownload(shared, `${mark}-reply.txt`, byte + 1);
    }
    await verifyIsolation();
    await Promise.all([
      sharedA.reload(),
      say(b.maker, sharedB, "room-b-only while A reloads"),
    ]);
    await inRoom(sharedA);
    await say(sharedA, a.maker, "room-a-only after reload");
    await verifyAddresses();
    await verifyIsolation();
    await sharedA.close();
    await say(sharedB, b.maker, "room-b-only still connected");
    await say(b.maker, sharedB, "room-b-only still receiving");
    assert.ok(
      !(await shown(a.maker)).some((line) => line.includes("room-b-only")),
    );
    for (const context of [sharedB.context(), a.maker.context()])
      await context.close();
  });

  await run("last-member", async () => {
    const { maker, link } = await create({ words: false });
    const { guest } = await joinByLink(link);
    await say(maker, guest, "Keep this message in place");
    const log = guest.getByRole("log");
    const row = log.getByText("Keep this message in place", { exact: true });
    const before = await Promise.all([log.boundingBox(), row.boundingBox()]);
    await button(maker, "Leave room").click();
    await button(maker, "Leave and clear").click();
    // The last member gets a persistent host status in the header instead
    // of a second, transient host-change notice.
    const host = guest.getByRole("status").filter({
      hasText: /^You are the host$/u,
    });
    await members(guest, 1);
    await within(guest, host.waitFor());
    const notice = guest.getByRole("status", { name: "Room host" });
    assert.equal(await notice.count(), 0, "No duplicate host announcement");
    const position = () => Promise.all([log.boundingBox(), row.boundingBox()]);
    assert.deepEqual(
      await position(),
      before,
      "Handoff moved the conversation",
    );
    // Check again after the eight-second lifetime of a room notice.
    await guest.waitForTimeout(8_500);
    assert.ok(await host.isVisible(), "The host status should remain");
    assert.equal(await notice.count(), 0);
    assert.deepEqual(
      await position(),
      before,
      "Clearing the notice moved the conversation",
    );
    await guest
      .getByRole("textbox", { name: "Message" })
      .fill("A draft for later");
    assert.ok(await button(guest, "Send message").isDisabled());
  });

  await run("connection-loss", async () => {
    const { maker, link } = await create({ words: false });
    const { guest } = await joinByLink(link);
    await members(maker, 2);
    await say(guest, maker, "before the connection broke");
    // Keep recovery records in order while the sender queues its message.
    // Releasing this gate restores the ordinary surviving peer channel.
    for (const page of [maker, guest]) {
      await page.waitForFunction(() =>
        window.__peers.some((p) => p.recovery?.readyState === "open"),
      );
      await page.evaluate(() => {
        const channel = window.__peers.find(
          (p) => p.recovery?.readyState === "open",
        ).recovery;
        const send = channel.send.bind(channel);
        const waiting = [];
        channel.send = (frame) => {
          waiting.push(frame);
        };
        window.__releaseRecovery = () => {
          channel.send = send;
          for (const frame of waiting) send(frame);
        };
      });
    }
    // Both pages stay in their rooms. Closing only the established data
    // channel forces the SDK to find and authenticate the same seat again.
    const interrupted = await maker.evaluate(() => {
      const open = window.__peers.filter(
        ({ channel }) => channel?.readyState === "open",
      );
      for (const { channel } of open) channel.close();
      return open.length;
    });
    assert.equal(interrupted, 1);
    await maker
      .getByRole("textbox", { name: "Message" })
      .fill("queued while the connection recovers");
    await button(maker, "Queue message").click({ timeout: 4000 });
    await maker
      .getByRole("log")
      .getByText("Queued", { exact: true })
      .waitFor({ timeout: 2000 });
    assert.equal(
      await guest
        .getByRole("log")
        .getByText("queued while the connection recovers", { exact: true })
        .count(),
      0,
    );
    await Promise.all(
      [maker, guest].map((page) =>
        page.evaluate(() => window.__releaseRecovery()),
      ),
    );
    await maker.waitForFunction(
      () =>
        window.__peers.some(({ channel }) => channel?.readyState === "open"),
      null,
      { timeout: 125_000 },
    );
    await say(maker, guest, "delivered on the new connection");
    await say(guest, maker, "back in the same room");
    await guest
      .getByRole("log")
      .getByText("queued while the connection recovers", { exact: true })
      .waitFor();
    assert.equal(
      await guest
        .getByRole("log")
        .getByText("queued while the connection recovers", { exact: true })
        .count(),
      1,
    );
    await maker
      .getByRole("log")
      .getByText("Queued", { exact: true })
      .waitFor({ state: "hidden" });
    await members(maker, 2);
    await members(guest, 2);
    for (const page of [maker, guest])
      assert.equal(
        await page
          .getByRole("log")
          .getByText("before the connection broke", { exact: true })
          .count(),
        1,
      );
  });

  for (const scenario of [
    "guest",
    "guest-blind",
    "guest-door-unavailable",
    "host",
  ])
    await run(scenario + "-return-after-reload", async () => {
      const { maker, link } = await create({ words: true });
      const { guest } = await joinByLink(link, {
        fastReload: scenario !== "guest-blind",
      });
      const [returning, remaining] =
        scenario === "host" ? [maker, guest] : [guest, maker];
      await say(returning, remaining, "before " + scenario + " reload");
      let knocks = 0,
        reservations = 0;
      returning.on("request", (req) => {
        if (new URL(req.url()).pathname === "/service/reserve") reservations++;
      });
      returning.on("websocket", (ws) =>
        ws.on("framesent", ({ payload }) => {
          if (typeof payload === "string" && payload.includes('"doorKnock"'))
            knocks++;
        }),
      );
      if (scenario === "guest-door-unavailable") {
        await returning.context().routeWebSocket(/.*/, (ws) => ws.close());
      }
      const started = Date.now();
      await returning.reload();
      await say(remaining, returning, "received after " + scenario + " reload");
      timings.push({
        path: scenario + " reload to incoming message delivered",
        ms: Date.now() - started,
      });
      if (scenario === "host" && stack) {
        assert.ok(
          Date.now() - started < 15_000,
          "a closed two-person host returns before the network-loss election timeout",
        );
      }
      await say(returning, remaining, "back after " + scenario + " reload");
      await members(returning, 2);
      if (scenario === "guest" || scenario === "host") {
        assert.ok(knocks > 0, "return through the enabled signaling door");
        assert.equal(
          reservations,
          0,
          "a successful fast return needs no blind booking",
        );
      } else if (scenario === "guest-blind") {
        assert.ok(reservations > 0, "opt-out uses a blind introduction");
        assert.equal(
          knocks,
          0,
          "a successful blind return needs no signaling knock",
        );
      } else if (scenario === "guest-door-unavailable") {
        assert.ok(reservations > 0, "a missing signaling door falls back");
      }
      await Promise.all([maker.context().close(), guest.context().close()]);
    });

  await run("operator-return", async () => {
    const { maker, link } = await create({ words: true });
    const { guest } = await joinByLink(link);
    await say(guest, maker, "before complete peer connection loss");
    for (const p of [maker, guest])
      await p.evaluate(() => {
        window.__beforeLoss = window.__peers.filter(
          ({ channel }) => channel?.readyState === "open",
        );
        if (window.__beforeLoss.length !== 1)
          throw Error("Expected one open room channel");
      });
    const started = Date.now();
    await Promise.all(
      [maker, guest].map((p) =>
        p.evaluate(() => {
          const { pc } = window.__beforeLoss[0];
          pc.close();
          pc.dispatchEvent(new Event("connectionstatechange"));
        }),
      ),
    );
    await say(guest, maker, "first message after complete connection loss");
    timings.push({
      path: "complete peer loss to guest message delivered",
      ms: Date.now() - started,
    });
    await say(maker, guest, "reply after complete connection loss");
    await members(maker, 2);
    await Promise.all([guest.context().close(), maker.context().close()]);
  });

  await run("background-return", async () => {
    const { maker, link } = await create({ words: false });
    const { guest } = await joinByLink(link);
    await say(maker, guest, "before the tab slept");
    for (const page of [maker, guest]) {
      await page.waitForFunction(() =>
        window.__peers.some(
          (p) =>
            p.channel?.readyState === "open" &&
            p.recovery?.readyState === "open",
        ),
      );
      await page.evaluate(() => {
        window.__beforeSleep = window.__peers.find(
          (p) => p.channel?.readyState === "open",
        );
      });
    }
    // A healthy path answers a wake probe without opening another connection.
    await guest.evaluate(() => window.dispatchEvent(new Event("online")));
    await guest.waitForTimeout(1500);
    await say(guest, maker, "after a healthy wake");
    assert.ok(
      await guest.evaluate(
        () => window.__beforeSleep.channel.readyState === "open",
      ),
    );

    // Model Safari still reporting an open channel after its counterpart
    // stopped receiving. Keep the separately negotiated recovery stream alive.
    await guest.evaluate(() => {
      Object.defineProperty(document, "visibilityState", {
        configurable: true,
        value: "hidden",
      });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    for (const page of [maker, guest])
      await page.evaluate(() => {
        window.__beforeSleep.channel.send = () => {};
      });
    await guest.waitForTimeout(3100);
    const woke = Date.now();
    await guest.evaluate(() => {
      delete document.visibilityState;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await guest.waitForFunction(
      () =>
        window.__peers.some(
          (p) => p !== window.__beforeSleep && p.channel?.readyState === "open",
        ),
      null,
      { timeout: 15_000 },
    );
    await say(guest, maker, "from the tab that resumed");
    timings.push({
      path: "wake with stale channel to guest message delivered",
      ms: Date.now() - woke,
    });
    await say(maker, guest, "reply on the replacement connection");
    await members(guest, 2);
  });

  await run("overlapping-rooms", async () => {
    const a = await create({ words: false });
    const { guest: alice } = await joinByLink(a.link);
    const b = await create({ words: false }, await a.maker.context().newPage());
    const { guest: bob } = await joinByLink(
      b.link,
      {},
      await alice.context().newPage(),
    );
    await say(alice, a.maker, "only room A before recovery");
    await say(bob, b.maker, "only room B before recovery");
    for (const page of [a.maker, alice, b.maker, bob])
      await page.waitForFunction(() =>
        window.__peers.some((p) => p.recovery?.readyState === "open"),
      );
    // Both endpoints lose the entire room A connection. Stop external
    // introductions in A. The peers still share a direct connection in B.
    for (const page of [a.maker, alice]) {
      await page.route(
        (url) => STORES.includes(url.origin),
        (route) => route.abort(),
      );
      await page.evaluate(() => {
        window.__recoveryKnocks = 0;
        const send = WebSocket.prototype.send;
        WebSocket.prototype.send = function (data) {
          if (
            typeof data === "string" &&
            JSON.parse(data).type === "doorKnock"
          ) {
            window.__recoveryKnocks++;
            return;
          }
          return send.call(this, data);
        };
      });
    }
    await Promise.all(
      [a.maker, alice].map((page) =>
        page.evaluate(() => {
          for (const { pc, room } of window.__peers)
            if (room && pc.connectionState === "connected") {
              pc.close();
              pc.dispatchEvent(new Event("connectionstatechange"));
            }
        }),
      ),
    );
    await a.maker.waitForFunction(
      () => window.__peers.filter((p) => p.room).length >= 2,
      null,
      { timeout: 18_000 },
    );
    await say(alice, a.maker, "only room A after recovery");
    await say(a.maker, alice, "only room A replied");
    await say(b.maker, bob, "only room B after recovery");
    for (const page of [a.maker, alice]) {
      assert.equal(await page.evaluate(() => window.__recoveryKnocks), 0);
      assert.ok(
        !(await page.getByRole("log").innerText()).includes("only room B"),
      );
    }
    for (const page of [b.maker, bob]) {
      assert.ok(
        await page.evaluate(() =>
          window.__peers.some((p) => p.recoveryRecords > 0),
        ),
      );
      assert.ok(
        !(await page.getByRole("log").innerText()).includes("only room A"),
      );
    }
  });

  await run("mesh-repair", async () => {
    const { maker, link } = await create({ words: false });
    const { guest: alice } = await joinByLink(link);
    const { guest: bob } = await joinByLink(link);
    for (const page of [maker, alice, bob]) {
      await members(page, 3);
      await page.waitForFunction(
        () =>
          window.__peers.filter(
            (p) => p.room && p.channel.readyState === "open",
          ).length === 2,
      );
    }
    // Break the coordinator's connection to Alice while both retain Bob.
    // Compare the browsers' own room certificates to identify the exact pair.
    const localPin = (page) =>
      page.evaluate(() =>
        window.__peers
          .find((p) => p.room && p.channel.readyState === "open")
          .pc.localDescription.sdp.match(/^a=fingerprint:sha-256 (.+)$/im)[1]
          .trim(),
      );
    const makerPin = await localPin(maker),
      alicePin = await localPin(alice);
    for (const [page, pin] of [
      [maker, alicePin],
      [alice, makerPin],
    ]) {
      await page.route(
        (url) => STORES.includes(url.origin),
        (route) => route.abort(),
      );
      await page.evaluate((remote) => {
        window.__recoveryKnocks = 0;
        const send = WebSocket.prototype.send;
        WebSocket.prototype.send = function (data) {
          if (
            typeof data === "string" &&
            JSON.parse(data).type === "doorKnock"
          ) {
            window.__recoveryKnocks++;
            return;
          }
          return send.call(this, data);
        };
        window.__broken = window.__peers.find(
          (p) =>
            p.room &&
            p.channel.readyState === "open" &&
            p.pc.remoteDescription.sdp.includes(remote),
        );
        const description = RTCPeerConnection.prototype.setRemoteDescription;
        const held = new Promise((resolve) => {
          window.__letPairRecover = resolve;
        });
        RTCPeerConnection.prototype.setRemoteDescription = async function (
          value,
        ) {
          if (value?.sdp?.includes(remote)) await held;
          return description.call(this, value);
        };
      }, pin);
      assert.ok(await page.evaluate(() => !!window.__broken));
    }
    await Promise.all(
      [maker, alice].map((page) =>
        page.evaluate(() => {
          window.__broken.pc.close();
          window.__broken.pc.dispatchEvent(new Event("connectionstatechange"));
        }),
      ),
    );
    await maker
      .locator(".room-status-bar")
      .getByText("1 connected · 1 reconnecting")
      .waitFor();
    await say(maker, bob, "still reaching the third member");
    await Promise.all(
      [maker, alice].map((page) =>
        page.evaluate(() => window.__letPairRecover()),
      ),
    );
    for (const [page, pin] of [
      [maker, alicePin],
      [alice, makerPin],
    ]) {
      await page.waitForFunction(
        (remote) =>
          window.__peers.some(
            (p) =>
              p !== window.__broken &&
              p.room &&
              p.channel.readyState === "open" &&
              p.pc.remoteDescription.sdp.includes(remote),
          ),
        pin,
        { timeout: 45_000 },
      );
      assert.equal(await page.evaluate(() => window.__recoveryKnocks), 0);
    }
    await say(alice, maker, "back through the third member");
    await say(maker, alice, "confirmed on the repaired connection");
    await members(bob, 3);
  });

  await run("coordinator-tab-closed", async () => {
    const { maker, link } = await create({ words: true });
    const { guest } = await joinByLink(link);
    await say(guest, maker, "before the host closed the tab");
    await maker.close();
    await guest
      .getByRole("status", { name: "Room host" })
      .filter({
        hasText: /^Hosting transferred automatically to you$/u,
      })
      .waitFor();
    const { guest: newcomer } = await joinByLink(link);
    await say(newcomer, guest, "joined after the original host closed the tab");
    await say(guest, newcomer, "the successor can reply");
  });

  await run("coordinator-reload", async () => {
    // In a room of two the coordinator reloads: it comes back as a member,
    // the other member manages invitations from then on (SDK 0.24.0), and the
    // same link still lets a newcomer in.
    const two = await create({ words: false });
    const { guest: other } = await joinByLink(two.link);
    await members(two.maker, 2);
    await say(other, two.maker, "before the reload");
    const started = Date.now();
    await Promise.all([
      two.maker.reload(),
      other
        .getByRole("status", { name: "Room host" })
        .filter({ hasText: /^Hosting transferred automatically to you$/u })
        .waitFor({ timeout: 90_000 }),
    ]);
    // The composer takes a draft while the page reconnects. The room is back
    // once the page has learned of the handover and neither page says
    // "Reconnecting…".
    await inRoom(two.maker);
    await within(
      two.maker,
      two.maker
        .getByText(/^Hosting transferred automatically to/u)
        .waitFor({ timeout: 90_000 }),
    );
    for (const page of [two.maker, other])
      await within(
        page,
        page
          .getByText("Reconnecting…", { exact: true })
          .first()
          .waitFor({ state: "hidden", timeout: 90_000 }),
      );
    timings.push({
      path: "coordinator of two, reload",
      ms: Date.now() - started,
    });
    await say(two.maker, other, "back after a reload");
    await say(other, two.maker, "welcome back");
    const { guest: third, ms } = await joinByLink(two.link);
    timings.push({ path: "link after the coordinator reloaded", ms });
    await members(other, 3);
    await say(third, other, "in after the handover");
    await shot(two.maker, "coordinator-reload");
    assertPlain(await shown(two.maker));
  });

  await run("retired", async () => {
    // A words-and-PIN room's link, and a room link of the release before.
    const old = await visitor();
    for (const fragment of [
      "#v5." + "A".repeat(43),
      "#p2party-group-blind-v4." + "B".repeat(64),
    ]) {
      await old.goto(origin + "/r/" + fragment);
      await within(
        old,
        old.getByText("This room uses an older format").waitFor(),
      );
    }
    await shot(old, "retired");
  });

  await run("retired-reload", async () => {
    // A tab that reloads out of a room of the release before is told, and
    // asks no server.
    const tab = await visitor();
    await tab.goto(origin + "/about/");
    await tab.evaluate(() =>
      sessionStorage.setItem("p2party.groupReload.v3", "{}"),
    );
    const elsewhere = [];
    tab.on("request", (request) => {
      if (new URL(request.url()).origin !== origin)
        elsewhere.push(request.url());
    });
    await tab.goto(origin + "/r/");
    await within(
      tab,
      tab
        .getByText("The room this tab had open uses an older room format")
        .waitFor(),
    );
    assert.equal(
      await tab.evaluate(() =>
        sessionStorage.getItem("p2party.groupReload.v3"),
      ),
      null,
      "The old record is removed",
    );
    assert.deepEqual(elsewhere, [], "No server is asked");
    await shot(tab, "retired-reload");
  });

  await run("retired-saved-rooms", async () => {
    // A browser that saved rooms of the retired kind is told once.
    const saved = await visitor();
    await saved.goto(origin + "/about/");
    await saved.evaluate(() => {
      localStorage.setItem(
        "roomAddresses",
        JSON.stringify({ ["A".repeat(22)]: "0".repeat(64) }),
      );
      localStorage.setItem("savedRoomCount.v2", "1");
    });
    await saved.goto(origin + "/r/");
    const notice = saved.getByRole("region", {
      name: "The rooms saved in this browser use an older room format",
    });
    await within(saved, notice.waitFor());
    assert.equal(
      await saved.evaluate(() => localStorage.getItem("roomAddresses")),
      null,
      "The saved rooms are removed",
    );
    await shot(saved, "retired-saved-rooms");
    await notice.getByRole("button", { name: "OK" }).click();
    await notice.waitFor({ state: "detached" });
    await saved.reload();
    await saved
      .getByRole("heading", { name: "Start a private room" })
      .waitFor();
    assert.equal(await notice.count(), 0, "It says so once");
  });

  await run("purge", async () => {
    // Purging everything closes the page's room first, then leaves nothing
    // of it in the browser: a reload does not bring it back.
    const { maker: purger } = await create({ words: false });
    // Alone in it, the room's message box is there, not yet enabled.
    const composer = purger.getByRole("textbox", { name: "Message" });
    await within(purger, composer.waitFor());
    const manage = purger.locator("summary", {
      hasText: "Manage on this device",
    });
    if (!(await manage.isVisible()))
      await purger
        .getByRole("button", { name: "Open room menu" })
        .filter({ visible: true })
        .click();
    await manage.filter({ visible: true }).click();
    await purger
      .getByRole("button", { name: /Account or everything/u })
      .filter({ visible: true })
      .click();
    await purger.getByRole("menuitem", { name: "Purge All Data" }).click();
    const report = purger.getByRole("dialog").getByRole("status");
    await within(purger, report.getByText("Everything purged").waitFor());
    await shot(purger, "purged");
    assert.equal(await composer.count(), 0, "The room is closed");
    // What the browser still keeps: files, this tab's records, and the
    // records in every database (the account menu reopens the SDK's, empty).
    const left = await purger.evaluate(async () => {
      const files = [];
      for await (const name of (await navigator.storage.getDirectory()).keys())
        files.push(name);
      const records = [];
      for (const { name } of await indexedDB.databases()) {
        const db = await new Promise((resolve, reject) => {
          const open = indexedDB.open(name);
          open.onsuccess = () => resolve(open.result);
          open.onerror = () => reject(open.error);
        });
        for (const store of db.objectStoreNames) {
          const count = await new Promise((resolve, reject) => {
            const request = db.transaction(store).objectStore(store).count();
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
          });
          if (count) records.push(`${name}/${store}: ${count}`);
        }
        db.close();
      }
      return { files, records, tab: Object.keys(sessionStorage) };
    });
    assert.deepEqual(left, { files: [], records: [], tab: [] });
    await purger.reload();
    await purger.waitForTimeout(3000);
    assert.equal(
      await composer.count(),
      0,
      "A reload does not reopen the room",
    );
  });
} finally {
  if (timings.length) {
    console.log(JSON.stringify({ tag, timings }));
    if (shots)
      writeFileSync(
        join(shots, `${tag}-timings.json`),
        JSON.stringify(timings, null, 2) + "\n",
      );
  }
  for (const context of contexts) await context.close().catch(() => {});
  await crossBrowser?.close();
  await browser.close();
}
