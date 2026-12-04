// A newcomer's room, end to end, in two headless Chromium profiles against the
// built site and a running local signaling server:
//
//   APP_URL=http://127.0.0.1:5840 SIGNALING_URL=ws://127.0.0.1:5841/ws \
//     node e2e/newcomer-room.mjs
//
// A and B open a direct invitation. After exchanging a message and file they
// reload, follow the rooms list and return to the room from a local bookmark.
// A document's original navigation timing entry retains a directly opened
// invitation URL. Both browsers remove its capability from the address,
// history state and title. Named-room creation is covered in named-room.mjs.
//
// Every host but loopback resolves to nothing and every other request is
// aborted, so no profile can reach a production service. INVITE_ORIGIN is
// the origin the copied link must name: https://p2party.com, unless the site
// was built with VITE_INVITE_ORIGIN.
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";

const app = process.env.APP_URL ?? "http://127.0.0.1:5840";
const signaling = process.env.SIGNALING_URL;
const inviteOrigin = process.env.INVITE_ORIGIN ?? "https://p2party.com";
assert(signaling, "Set SIGNALING_URL to a running local signaling server");
for (const url of [new URL(app), new URL(signaling)])
  assert(
    ["127.0.0.1", "localhost"].includes(url.hostname),
    "Only a local stack is allowed",
  );

const report = { app, signaling, inviteOrigin, checks: [], passed: false };
const log = (...args) =>
  console.log(new Date().toISOString().slice(11, 19), ...args);
const check = (name, ok, detail) => {
  report.checks.push({ name, ok: Boolean(ok), detail });
  log(ok ? "PASS" : "FAIL", name);
  assert(ok, `${name}: ${JSON.stringify(detail)}`);
};

const local = (url) => ["127.0.0.1", "localhost"].includes(url.hostname);

const profile = async (browser, tag, viewport) => {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  await context.grantPermissions(["clipboard-read", "clipboard-write"], {
    origin: new URL(app).origin,
  });
  const external = [];
  await context.route(
    (url) => !local(url),
    (route) => {
      external.push(route.request().url());
      return route.abort();
    },
  );
  await context.addInitScript((url) => {
    // usehooks-ts stores JSON. Only on a fresh profile.
    if (localStorage.getItem("signalingServerUrl") === null) {
      localStorage.setItem("signalingServerUrl", JSON.stringify(url));
      localStorage.setItem("stunServerUrls", JSON.stringify([]));
    }
  }, signaling);
  await context.addInitScript(() => {
    window.observedPeers = [];
    const Native = RTCPeerConnection;
    window.RTCPeerConnection = class extends Native {
      constructor(config) {
        super(config);
        window.observedPeers.push(this);
      }
    };
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(`${tag}: ${error.message}`));
  return { tag, context, page, external, errors };
};

const until = async (page, read, arg, label, timeout = 60_000) => {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    last = await page.evaluate(read, arg).catch(() => undefined);
    if (last) return last;
    await page.waitForTimeout(250);
  }
  throw new Error(`${label}: timed out (last=${JSON.stringify(last)})`);
};

const authenticated = (capability) => {
  const P = window.p2party;
  const room = P?.roomSelector(P.store.getState()).find(
    (r) => r.url === capability,
  );
  return room
    ? room.peers.filter(
        (peer) =>
          room.handshakeStatusByPeer?.[peer.peerId]?.status === "authenticated",
      ).length
    : 0;
};
const bodyHas = (text) => document.body.innerText.includes(text);

/** Where the capability appears in what outlives the moment. */
const exposure = (capability) => {
  const navigation = performance.getEntriesByType("navigation")[0];
  const fields = {
    href: location.href,
    historyState: JSON.stringify(history.state),
    title: document.title,
    navigationEntry: navigation ? navigation.name : "",
  };
  return Object.fromEntries(
    Object.entries(fields).map(([name, value]) => [
      name,
      value.includes(capability),
    ]),
  );
};

const sendText = async (p, text) => {
  await until(
    p.page,
    () => document.querySelector("textarea")?.disabled === false,
    null,
    `${p.tag} can type`,
  );
  await p.page.locator("textarea").fill(text);
  await p.page.keyboard.press("Enter");
};
const sendFile = (p, name) =>
  p.page.locator("input[type=file]").setInputFiles({
    name,
    mimeType: "text/plain",
    buffer: Buffer.from(`${name} body`),
  });
const fileShown = (p, name) =>
  until(
    p.page,
    (n) =>
      [...document.querySelectorAll(".font-mono")].some(
        (element) => element.textContent === n,
      ),
    name,
    `${p.tag} shows ${name}`,
  );

const browser = await chromium.launch({
  headless: true,
  args: [
    // Host candidates as plain addresses: the resolver below answers no
    // ".local" name.
    "--disable-features=WebRtcHideLocalIpsWithMdns",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost",
  ],
});
const A = await profile(browser, "A", { width: 1280, height: 800 });
const B = await profile(browser, "B", { width: 390, height: 844 });
try {
  // Start from a direct invitation for the routing, storage and history checks.
  // named-room.mjs covers the creator and guest entry forms.
  await A.page.goto(app + "/r/#v5." + randomBytes(32).toString("base64url"), {
    waitUntil: "networkidle",
  });
  await A.page
    .getByRole("button", { name: /^(?:Agree and connect|Connect)$/ })
    .click();
  await until(A.page, bodyHas, "Your room is ready", "existing room is ready");
  await A.page
    .getByRole("button", { name: "Rename on this device", exact: true })
    .click();
  await A.page
    .getByLabel("Name on this device", { exact: true })
    .fill("Friday book club");
  await A.page.getByRole("button", { name: "Save name", exact: true }).click();
  const address = A.page.url();
  check(
    "the creator's address is local from the start",
    /\/r\/#local\.[A-Za-z0-9_-]{22}$/u.test(address),
    address,
  );
  const capability = (
    await A.page.evaluate(() => {
      const P = window.p2party;
      return P.roomSelector(P.store.getState()).find((r) => r.id)?.url;
    })
  ).toLowerCase();

  // 2. The link, from the panel's Copy button.
  await A.page.getByRole("button", { name: "Copy link", exact: true }).click();
  const copied = await A.page.evaluate(() => navigator.clipboard.readText());
  check(
    "the copied link names the invitation origin",
    new URL(copied).origin === inviteOrigin,
    new URL(copied).origin,
  );
  const fragment = copied.slice(copied.indexOf("#") + 1).split("&")[0];
  check("the copied link carries the invitation", fragment.startsWith("v5."));

  // 3. B joins from it.
  await B.page.goto(app + copied.slice(new URL(copied).origin.length), {
    waitUntil: "networkidle",
  });
  await B.page
    .getByRole("button", { name: /^(?:Agree and connect|Connect)$/ })
    .click();
  await until(A.page, authenticated, capability, "A authenticates B");
  await until(B.page, authenticated, capability, "B authenticates A");
  await until(
    B.page,
    () => location.hash.startsWith("#local."),
    null,
    "B's address becomes local",
  );

  for (const person of [A, B]) {
    const layout = await person.page.evaluate(() => {
      const header = document.querySelector(".site-header-room");
      const bar = header?.querySelector("nav");
      const sidebar = document.querySelector("nav.border-darkOrange");
      const mobile = document.querySelector(".room-mobile-toolbar");
      const rect = bar?.getBoundingClientRect();
      return {
        width: innerWidth,
        actual: rect?.width,
        left: rect?.left,
        overflow: document.documentElement.scrollWidth > innerWidth,
        header: header && getComputedStyle(header).backgroundColor,
        sidebar: sidebar && getComputedStyle(sidebar).backgroundColor,
        mobile: mobile && getComputedStyle(mobile).backgroundColor,
      };
    });
    check(
      person.tag +
        " room navigation spans the viewport and matches the sidebar",
      layout.left === 0 &&
        layout.actual === layout.width &&
        !layout.overflow &&
        layout.header &&
        layout.header === layout.sidebar &&
        layout.mobile === layout.header,
      layout,
    );
  }

  // 4. Where the invitation is now. The capability is checked in both of the
  //    spellings an address can carry: hex, and the link's base64url.
  for (const p of [A, B]) {
    const seen = {
      hex: await p.page.evaluate(exposure, capability),
      link: await p.page.evaluate(exposure, fragment),
    };
    report[`exposure${p.tag}`] = seen;
    for (const field of ["href", "historyState", "title"])
      check(
        `${p.tag}: ${field} does not hold the invitation`,
        !seen.hex[field] && !seen.link[field],
        seen,
      );
  }
  for (const profile of [A, B]) {
    const seen = report[`exposure${profile.tag}`];
    check(
      `${profile.tag}'s directly opened invitation remains in its original navigation entry`,
      seen.link.navigationEntry && !seen.hex.navigationEntry,
      seen,
    );
  }

  // 5. A text and a file each way.
  await sendText(A, "hello from A");
  await until(B.page, bodyHas, "hello from A", "B gets A's text");
  await sendText(B, "hello from B");
  await until(A.page, bodyHas, "hello from B", "A gets B's text");
  await sendFile(A, "from-a.txt");
  await fileShown(B, "from-a.txt");
  await sendFile(B, "from-b.txt");
  await fileShown(A, "from-b.txt");
  check("a text and a file each way", true);

  for (const { page, tag } of [A, B]) {
    const types = await page.evaluate(async () => {
      const result = [];
      for (const pc of window.observedPeers.filter(
        (peer) => peer.connectionState === "connected",
      )) {
        const stats = await pc.getStats();
        for (const stat of stats.values()) {
          if (stat.type !== "transport" || !stat.selectedCandidatePairId)
            continue;
          const pair = stats.get(stat.selectedCandidatePairId);
          result.push(
            stats.get(pair.localCandidateId)?.candidateType,
            stats.get(pair.remoteCandidateId)?.candidateType,
          );
        }
      }
      return result;
    });
    check(
      tag + " sent messages and files on a direct path",
      types.length > 0 &&
        types.every((type) => ["host", "srflx", "prflx"].includes(type)),
      types,
    );
  }

  // 6. A reloads and carries on.
  await A.page.reload({ waitUntil: "networkidle" });
  check("a reload keeps the local address", A.page.url() === address);
  await until(A.page, authenticated, capability, "A back with B after reload");
  await sendText(A, "after the reload");
  await until(B.page, bodyHas, "after the reload", "B gets it");
  const reloaded = await A.page.evaluate(exposure, fragment);
  check(
    "after a reload nothing in A's page holds the invitation",
    Object.values(reloaded).every((value) => !value),
    reloaded,
  );

  // 7. To the rooms list and back.
  await A.page
    .getByRole("navigation", { name: "Site navigation" })
    .getByRole("link", { name: "Rooms", exact: true })
    .click();
  await A.page.waitForURL(/\/rooms\/$/u);
  await until(A.page, bodyHas, "after the reload", "the list shows it");
  check(
    "the rooms list shows the last message, not a placeholder",
    !(await A.page.locator("main li").innerText()).includes("No message "),
  );
  await A.page.goBack();
  await A.page.waitForURL(address);
  await until(A.page, authenticated, capability, "the room after Back");
  await A.page.goForward();
  await A.page.waitForURL(/\/rooms\/$/u);
  await A.page.goBack();
  await A.page.waitForURL(address);
  await sendText(A, "after back and forward");
  await until(B.page, bodyHas, "after back and forward", "B gets it");
  check("Back and Forward reopen the room", true);

  // 8. A bookmark of the address, in the same browser.
  const bookmark = await A.context.newPage();
  await bookmark.goto(address, { waitUntil: "networkidle" });
  await until(bookmark, bodyHas, "after back and forward", "bookmark");
  check("a bookmark of the address reopens the room", true);
  await bookmark.close();

  // 9. The address in another browser.
  const elsewhere = await B.context.newPage();
  await elsewhere.goto(address, { waitUntil: "networkidle" });
  await until(
    elsewhere,
    bodyHas,
    "This address only works on the device it was made on.",
    "another device",
  );
  for (const action of ["Start a new room", "Go to the home page"])
    check(
      `the other browser is offered "${action}"`,
      (await elsewhere.getByText(action, { exact: true }).count()) === 1,
    );
  await elsewhere.close();

  // A second room on the same tab must get its own history and local address.
  const openRooms = () =>
    A.page
      .getByRole("navigation", { name: "Site navigation" })
      .getByRole("link", { name: "Rooms", exact: true })
      .click();
  await openRooms();
  await A.page
    .getByRole("button", { name: "Create a room", exact: true })
    .click();
  await A.page
    .getByRole("dialog", { name: "Create a room" })
    .getByLabel("Two-word room name")
    .fill("Garden Party");
  await A.page
    .getByRole("button", { name: "Create room", exact: true })
    .click();
  await until(A.page, bodyHas, "Invite someone", "A's second room");
  check(
    "an edited room name appears on its invitation",
    (await A.page.locator("[data-room-invite-name]").innerText()) ===
      "garden party",
  );
  check(
    "the second room gets its own local address",
    A.page.url() !== address && /#local\./u.test(A.page.url()),
  );
  check(
    "the first room's messages stay in the first room",
    !(await A.page.locator("main").innerText()).includes(
      "after back and forward",
    ),
  );
  await openRooms();
  const original = new URL(address);
  await A.page
    .locator(`a[href="${original.pathname}${original.hash}"]`)
    .first()
    .click();
  await A.page.waitForURL(address);
  await until(
    A.page,
    authenticated,
    capability,
    "A and B after visiting a second room",
  );
  await sendText(A, "back from the second room");
  await until(
    B.page,
    bodyHas,
    "back from the second room",
    "B receives a new message",
  );
  check("returning to the original room restores live delivery", true);

  check("no page error", A.errors.length + B.errors.length === 0, [
    ...A.errors,
    ...B.errors,
  ]);
  check(
    "no request left the machine",
    A.external.length + B.external.length === 0,
    [...A.external, ...B.external],
  );
  report.passed = true;
} catch (error) {
  for (const participant of [A, B]) {
    const state = await participant.page
      .evaluate(() => {
        const sdk = window.p2party;
        const text = document.body.innerText;
        const rooms = sdk?.roomSelector(sdk.store.getState()) ?? [];
        return {
          rooms: rooms.map((r) => ({
            active: r.signalingActive,
            peers: r.peers.length,
            channelPeers: r.channels.find((c) => c.label === "main")?.peerIds
              .length,
            handshakes: Object.values(r.handshakeStatusByPeer ?? {}).map(
              (x) => [x.status, x.reason],
            ),
            authenticated: Object.values(r.handshakeStatusByPeer ?? {}).filter(
              (x) => x.status === "authenticated",
            ).length,
          })),
          connections: [...(window.observedPeers ?? [])]
            .slice(-6)
            .map((pc) => [
              pc.connectionState,
              pc.iceConnectionState,
              pc.signalingState,
            ]),
          route: document.querySelector(".composer-route [role=status]")
            ?.textContent,
          notices: [
            "Finish or cancel",
            "Could not reach everyone",
            "Relay delivery failed",
            "Delivery was incomplete",
            "Enter the room PIN",
            "Open Connection and reconnect",
          ].filter((str) => text.includes(str)),
        };
      })
      .catch(() => ({}));
    log(participant.tag, JSON.stringify(state));
  }
  throw error;
} finally {
  mkdirSync(new URL("../logs/newcomer-room/", import.meta.url), {
    recursive: true,
  });
  writeFileSync(
    new URL(`../logs/newcomer-room/result.json`, import.meta.url),
    JSON.stringify(report, null, 2),
  );
  await browser.close();
}
log("passed:", report.passed);
