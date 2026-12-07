// One room, every way in, against a local stack: p2party-server (signal and
// introduce roles) on loopback, its two introduction stores standing in for
// the hosted ones, and a site built to name that server
// (VITE_SERVER_DIRECTORY). See e2e/one-room-stack.sh.
//
//   APP_URL=http://127.0.0.1:5840 BROWSER=chromium VIEWPORT=390x700 \
//   SHOTS=/path/to/screenshots node e2e/one-room.mjs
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
// turn the words on turns them off and the words then find nothing, joining
// by words from a room asks first and leaves it properly, and a named room's
// old link, a link of the release before and a tab reloaded out of an old
// room show the retired notice. Each Join is timed to the moment the
// page is in the room.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, webkit } from "playwright";
import { downloadHash } from "./private-group-browser.mjs";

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
const tag = `${process.env.BROWSER ?? "chromium"}-${width}x${height}`;
const STORES = [
  "https://validator-1.p2party.com",
  "https://validator-2.p2party.com",
];
// The operator's lookup server, as e2e/one-room-stack.sh has the second
// server publish it.
const LOOKUP = "stun:stun.p2party.com:3478";
if (shots) mkdirSync(shots, { recursive: true });

const browser = await engine.launch(
  engine === chromium && stack
    ? {
        args: [
          "--no-proxy-server",
          "--allow-loopback-in-peer-connection",
          "--disable-features=WebRtcHideLocalIpsWithMdns",
        ],
      }
    : {},
);
const timings = [];
const contexts = [];

/**
 * A browser of its own. `stores: false` blocks the introduction stores. With
 * `hold`, everything its first room link brings arrives `hold` ms late, and
 * `window.cutRoomLink()` ends that link with whatever it still holds: the
 * room can act before this tab learns of it.
 */
async function visitor({ stores = true, hold = 0 } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    acceptDownloads: true,
    ignoreHTTPSErrors: Boolean(stack),
  });
  contexts.push(context);
  if (engine === chromium)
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
      return response ? route.fulfill({ response }) : route.abort();
    },
  );
  await context.addInitScript(() => {
    // Every peer connection the page makes: the ICE servers it names, and
    // whether a room link's channel opened on it.
    window.__peers = [];
    const RTC = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends RTC {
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
  });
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
  if (shots) await page.screenshot({ path: join(shots, `${tag}-${name}.png`) });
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
async function say(from, to, text) {
  await from.getByRole("textbox", { name: "Message" }).fill(text);
  await within(from, button(from, "Send message").click());
  await within(
    to,
    to.getByRole("log").getByText(text, { exact: true }).waitFor(),
  );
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
  const section = page.locator("details.room-words").first();
  await within(page, section.waitFor());
  if (!(await section.evaluate((details) => details.open)))
    await section.locator("summary").click();
  return page.getByRole("group", { name: "Words and PIN" }).first();
}

/** Create a room from the home page, the switch as asked. */
async function create({ words }, page) {
  const maker = page ?? (await visitor());
  await maker.goto(origin);
  await button(maker, "Create a room").click();
  const dialog = maker.getByRole("dialog");
  const toggle = dialog.getByRole("checkbox", {
    name: /join with words and a PIN/u,
  });
  assert.equal(await toggle.isChecked(), false, "The switch starts off");
  if (words) await toggle.check();
  await shot(maker, "create");
  await button(dialog, "Create room").click();
  await maker.waitForURL(origin + "/r/");
  const link = new URL(await copy(maker, "Copy link"));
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
  await shot(guest, options.stores === false ? "join-blocked" : "join");
  const started = Date.now();
  await button(guest, "Join").click();
  await inRoom(guest);
  return { guest, ms: Date.now() - started };
}

/** Type the words and the PIN on /rooms/; time Join to in the room. */
async function joinByWords(
  name,
  pin,
  { expectIn = true, page, hold = 0 } = {},
) {
  const guest = page ?? (await visitor({ hold }));
  if (page)
    // In the page, as the header's Rooms link goes: the room stays open.
    await guest.evaluate(() => {
      history.pushState(null, "", "/rooms/");
      dispatchEvent(new PopStateEvent("popstate"));
    });
  else await guest.goto(origin + "/rooms/");
  await guest.getByLabel("Link or room name").fill(name);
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

const run = async (name, body) => {
  if (only && !only.includes(name)) return;
  const started = Date.now();
  await body();
  console.log(`ok ${tag} ${name} (${Date.now() - started} ms)`);
};

try {
  const { maker, link, name, pin } = await create({ words: true });

  await run("room-link", async () => {
    const shared = await create({ words: false });
    const guest = await visitor();
    await guest.goto(origin + "/r/");
    await guest.getByRole("heading", { name: "Join a room" }).waitFor();
    await guest
      .getByRole("textbox", { name: "Room link" })
      .fill(shared.link.href);
    await button(guest, "Open room link").click();
    await button(guest, "Join").click();
    await inRoom(guest);
    await say(guest, shared.maker, "joined using the shared URL");
    await Promise.all([
      guest.context().close(),
      shared.maker.context().close(),
    ]);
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
    // A member of this room types another room's words: the form asks first,
    // then leaves properly, and this room sees one member fewer. (Leaving
    // also changes this room's words, which every member could read.)
    const member = await joinByLink(link);
    const size = await maker
      .locator('ul[aria-label="Room members"] li')
      .count();
    const other = await create({ words: true });
    await joinByWords(other.name, other.pin, { page: member.guest });
    const ask = member.guest.getByRole("alertdialog", {
      name: "Leave your room?",
    });
    await ask.waitFor();
    await shot(member.guest, "leave-to-join");
    await ask.getByRole("button", { name: "Leave and join" }).click();
    await member.guest.waitForURL(origin + "/r/");
    await inRoom(member.guest);
    await members(maker, size - 1);
    await say(member.guest, other.maker, "hello from the next room");
    // The tab's reload record is the new room's.
    await member.guest.reload();
    await inRoom(member.guest);
    await say(member.guest, other.maker, "still in the next room");
  });

  await run("two-rooms", async () => {
    // Two tab-local seats share an origin, IndexedDB and a browser profile.
    // Each founder has an independent profile and sees only its own room.
    const [a, b] = await Promise.all([
      create({ words: false }),
      create({ words: false }),
    ]);
    assert.notEqual(
      a.link.hash,
      b.link.hash,
      "Each room has its own invitation",
    );
    const { guest: sharedA } = await joinByLink(a.link);
    const sharedB = await sharedA.context().newPage();
    await joinByLink(b.link, {}, sharedB);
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
    await verifyIsolation();
    await sharedA.close();
    await say(sharedB, b.maker, "room-b-only still connected");
    await say(b.maker, sharedB, "room-b-only still receiving");
    assert.ok(
      !(await shown(a.maker)).some((line) => line.includes("room-b-only")),
    );
    for (const context of [
      sharedB.context(),
      a.maker.context(),
      b.maker.context(),
    ])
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
    const notice = guest.getByRole("status", { name: "Room host" }).filter({
      hasText: /^Hosting transferred automatically to you$/u,
    });
    await notice.waitFor();
    await members(guest, 1);
    const position = () => Promise.all([log.boundingBox(), row.boundingBox()]);
    assert.deepEqual(
      await position(),
      before,
      "Handoff moved the conversation",
    );
    await notice.waitFor({ state: "hidden", timeout: 15_000 });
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
    await saved.goto(origin + "/rooms/");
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
    await saved.getByRole("heading", { name: "Your rooms" }).waitFor();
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
  await browser.close();
}
