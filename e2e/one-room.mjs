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
// (the link's own backup way, nothing asked), and by the words and the PIN.
// Text and a file go both ways, a reload returns to the same seat, a guest
// whose link is cut as it is added or seated comes in without a tap, the
// switch off means the words find nothing, and a named room's old link shows
// the retired notice. Each Join is timed to the moment the page is in the
// room.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, webkit } from "playwright";

const origin = new URL(process.env.APP_URL ?? "http://127.0.0.1:5840").origin;
const stack = process.env.STACK_URL ?? "http://127.0.0.1:55611";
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
if (shots) mkdirSync(shots, { recursive: true });

const browser = await engine.launch(
  engine === chromium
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
    ignoreHTTPSErrors: true,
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
    page.on("websocket", (ws) => console.log("websocket", ws.url()));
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
  await button(page, name).click();
  await page.waitForFunction(() => window.__clip.length > 10);
  return page.evaluate(() => window.__clip);
}
/** Waits; a timeout says what the page showed. */
async function within(page, wait) {
  try {
    return await wait;
  } catch (error) {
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
async function sendFile(from, to, name, bytes) {
  await from.locator('input[type="file"]').first().setInputFiles({
    name,
    mimeType: "application/octet-stream",
    buffer: bytes,
  });
  await within(to, to.getByRole("log").getByText(name).first().waitFor());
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

/** Create a room from the home page, the switch as asked. */
async function create({ words }) {
  const maker = await visitor();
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
    const panel = maker.getByRole("group", { name: "Words and PIN" }).first();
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
async function joinByLink(link, options = {}) {
  const guest = await visitor(options);
  await guest.goto(origin + link.pathname + link.hash);
  await button(guest, "Join").waitFor();
  await shot(guest, options.stores === false ? "join-blocked" : "join");
  const started = Date.now();
  await button(guest, "Join").click();
  await inRoom(guest);
  return { guest, ms: Date.now() - started };
}

/** Type the words and the PIN on /rooms/; time Join to in the room. */
async function joinByWords(name, pin, { expectIn = true } = {}) {
  const guest = await visitor();
  await guest.goto(origin + "/rooms/");
  await guest.getByLabel("Link or room name").fill(name);
  await guest.getByLabel("Four-word PIN").fill(pin);
  await shot(guest, "words-form");
  const started = Date.now();
  await button(guest, "Join room").click();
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
    const { guest, ms } = await joinByLink(link, { stores: false });
    timings.push({ path: "link with the stores blocked", ms });
    await say(guest, maker, "hello through the backup way");
    assertPlain(await shown(guest));
  });

  await run("words", async () => {
    const { guest, ms } = await joinByWords(name, pin);
    timings.push({ path: "words and PIN", ms });
    await say(guest, maker, "hello by the words");
    await shot(guest, "in-room-words");
    assertPlain(await shown(guest));
  });

  await run("reload", async () => {
    const { guest } = await joinByLink(link);
    // Seated: the room has certified this member and a text went through.
    await say(guest, maker, "before a reload");
    const before = await maker
      .locator('ul[aria-label="Room members"] li')
      .count();
    const started = Date.now();
    await guest.reload();
    await inRoom(guest);
    timings.push({ path: "reload to the same seat", ms: Date.now() - started });
    await say(guest, maker, "back after a reload");
    assert.equal(
      await maker.locator('ul[aria-label="Room members"] li').count(),
      before,
      "A reload takes the same seat",
    );
  });

  // The link breaks once the room has added the guest (1 step) or seated it
  // (2): the guest has not heard, and must come in by itself as the same
  // identity, with one seat.
  for (const [what, changes] of [
    ["cut-at-add", 1],
    ["cut-at-seat", 2],
  ])
    await run(what, async () => {
      const roster = maker.locator('ul[aria-label="Room members"]').first();
      const before = Number(await roster.getAttribute("data-membership-epoch"));
      const size = await roster.locator("li").count();
      const guest = await visitor({ hold: 4000 });
      await guest.goto(origin + link.pathname + link.hash);
      await button(guest, "Join").click();
      await within(
        maker,
        maker.waitForFunction(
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
      const cutAt = Date.now();
      await members(guest, size + 1);
      await members(maker, size + 1);
      timings.push({ path: what + ", cut to seated", ms: Date.now() - cutAt });
      await say(guest, maker, "recovered after " + what);
    });

  await run("switch-off", async () => {
    // With guests in, the invitation sits behind the room's invite button.
    const words = maker.getByRole("group", { name: "Words and PIN" }).first();
    if (!(await words.isVisible())) {
      const invite = maker
        .getByText("Invite to room", { exact: true })
        .filter({ visible: true })
        .first();
      if (!(await invite.isVisible()))
        await button(maker, "Open room menu").click();
      await invite.click();
    }
    // The switch shows the room's state, which changes once the room agrees.
    await words
      .getByRole("checkbox", { name: /join with words and a PIN/u })
      .click();
    await within(
      maker,
      words
        .getByLabel("Room words", { exact: true })
        .waitFor({ state: "detached" }),
    );
    await shot(maker, "words-turned-off");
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

  await run("retired", async () => {
    const old = await visitor();
    await old.goto(origin + "/r/#v5." + "A".repeat(43));
    await within(
      old,
      old.getByText("This invitation uses an older room format").waitFor(),
    );
    await shot(old, "retired");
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
