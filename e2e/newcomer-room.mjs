// A newcomer's room, end to end, in two headless Chromium profiles against the
// built site and a running local signaling server:
//
//   APP_URL=http://127.0.0.1:5840 SIGNALING_URL=ws://127.0.0.1:5841/ws \
//     node e2e/newcomer-room.mjs
//
// A makes a room (one dialog, no second "join?"), copies the invitation from
// the room's panel, B joins from it; a text and a file go each way; A reloads
// and carries on; A leaves for the rooms list through the site's navigation,
// comes back with Back, goes Forward and Back again; a bookmark of A's address
// reopens the room; A's address in B's browser names nothing there.
//
// Where the invitation may be after joining is asserted exactly. Neither page
// keeps it in the address, the history state or the title, and the creator's
// navigation entry never saw it. The joiner's navigation entry still holds it:
// a document's navigation entry keeps the URL it was loaded from, whatever
// history.replaceState does later. That is asserted too, so a change in either
// direction is noticed; tests/prerenderedSite.test.ts makes sure no shipped
// code reads timing entry names or sends beacons.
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

// Set to "available" with a local TURN service or "unavailable" without one.
const relayCheck = process.env.RELAY_CHECK;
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
  if (relayCheck)
    await context.addInitScript(() => {
      window.messageRoutes = [];
      window.observedPeers = new Set();
      // Observe native sends on per-message channels. Store only candidate types.
      const createChannel = RTCPeerConnection.prototype.createDataChannel;
      RTCPeerConnection.prototype.createDataChannel = function (...args) {
        const channel = createChannel.apply(this, args);
        if (channel.label.length < 64) return channel;
        const pc = this;
        window.observedPeers.add(pc);
        const send = channel.send.bind(channel);
        channel.send = (data) => {
          const policy = pc.getConfiguration().iceTransportPolicy;
          const pair =
            pc.sctp?.transport?.iceTransport?.getSelectedCandidatePair?.();
          if (pair?.local?.type)
            window.messageRoutes.push({ policy, type: pair.local.type });
          else
            void pc.getStats().then((stats) => {
              for (const row of stats.values()) {
                if (row.type !== "transport" || !row.selectedCandidatePairId)
                  continue;
                const local = stats.get(
                  stats.get(row.selectedCandidatePairId)?.localCandidateId,
                );
                if (local)
                  window.messageRoutes.push({
                    policy,
                    type: local.candidateType,
                  });
              }
            });
          return send(data);
        };
        return channel;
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
  // Open a previously issued link via the compatibility reader. The named
  // creation flow has separate two-browser coverage in named-room.mjs.
  await A.page.goto(app, { waitUntil: "networkidle" });
  await A.page
    .getByText("Open a saved room or older invitation", { exact: true })
    .click();
  const oldLink =
    inviteOrigin + "/r/#v1." + randomBytes(32).toString("base64url");
  await A.page.getByLabel("Saved name or older invitation").fill(oldLink);
  await A.page
    .getByRole("button", { name: "Open invitation", exact: true })
    .click();
  await A.page.getByRole("button", { name: "Connect", exact: true }).click();
  await until(A.page, bodyHas, "Your room is ready", "existing room is ready");
  await A.page
    .getByRole("button", { name: "Name on this device", exact: true })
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
  check("the copied link carries the invitation", fragment.startsWith("v1."));

  // 3. B joins from it.
  if (relayCheck) {
    await A.page.getByRole("button", { name: "Show 24 invite words" }).click();
    const words = await A.page.locator(".invite-phrase").innerText();
    assert.equal(words.trim().split(/\s+/u).length, 24);
    await B.page.goto(app, { waitUntil: "networkidle" });
    await B.page
      .getByText("Open a saved room or older invitation", { exact: true })
      .click();
    const form = B.page.locator(".room-entry details form");
    await form.getByRole("textbox").fill(words);
    await form
      .getByRole("button", { name: "Open invitation", exact: true })
      .click();
  } else {
    await B.page.goto(app + copied.slice(new URL(copied).origin.length), {
      waitUntil: "networkidle",
    });
  }
  if (process.env.ROOM_START_RELAY_PEER === "1") {
    const preferred = B.page.getByRole("dialog").locator(".room-connection");
    await preferred.locator("summary").click();
    await preferred.getByRole("radio", { name: /Relay only/ }).check();
  }
  await B.page.getByRole("button", { name: "Connect", exact: true }).click();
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
  if (process.env.ROOM_START_RELAY_PEER === "1") {
    const relayed = await B.page.evaluate((capability) => {
      const sdk = window.p2party;
      const room = sdk
        .roomSelector(sdk.store.getState())
        .find((r) => r.url === capability);
      return sdk.channelRecipients(room.id, "main", true).length;
    }, capability);
    check(
      "the join dialog establishes the peer's persistent relay-only route",
      relayed === 1,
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
  check(
    "A's navigation entry never held the invitation",
    !report.exposureA.hex.navigationEntry &&
      !report.exposureA.link.navigationEntry,
    report.exposureA,
  );
  check(
    relayCheck
      ? "pasted words leave no invite in navigation history"
      : "an opened invite remains only in the original navigation entry",
    report.exposureB.link.navigationEntry === !relayCheck,
    report.exposureB,
  );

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

  if (relayCheck) {
    const route = A.page.getByRole("button", { name: "Relay this message" });
    await route.click();
    check(
      "one-time route is selected",
      (await route.getAttribute("aria-pressed")) === "true",
    );
    await A.page.evaluate(() => {
      window.messageRoutes = [];
    });
    await sendText(A, "once through TURN");
    if (relayCheck === "available") {
      await until(
        B.page,
        bodyHas,
        "once through TURN",
        "relayed text arrived",
        35000,
      );
      await until(
        A.page,
        () =>
          document
            .querySelector(".composer-route button")
            ?.getAttribute("aria-pressed") === "false" &&
          !document.querySelector(".composer-route button")?.disabled,
        null,
        "route reset after confirmation",
        35000,
      );
      const used = await A.page.evaluate(() => window.messageRoutes);
      check(
        "every observed message send used relay-only ICE and a native relay candidate",
        used.length &&
          used.every(
            ({ policy, type }) => policy === "relay" && type === "relay",
          ),
      );
    } else {
      await until(
        A.page,
        bodyHas,
        "Your message was not sent",
        "unavailable TURN keeps the draft",
        45000,
      );
      await until(
        A.page,
        () => !document.querySelector(".composer-route button")?.disabled,
        null,
        "room restored",
      );
      check(
        "no message channel transmitted when TURN was unavailable",
        !(await A.page.evaluate(() => window.messageRoutes.length)),
      );
      check(
        "relay failure keeps the exact draft",
        (await A.page.locator("textarea").inputValue()) === "once through TURN",
      );
      check(
        "the other browser received nothing",
        !(await B.page.evaluate(bodyHas, "once through TURN")),
      );
      await route.click();
    }
    await A.page.evaluate(() => {
      window.messageRoutes = [];
    });
    await sendText(A, "ordinary route again");
    await until(
      B.page,
      bodyHas,
      "ordinary route again",
      "normal delivery resumes",
    );
    const normal = await A.page.evaluate(() => window.messageRoutes);
    check(
      "next ordinary send follows the room's automatic policy",
      normal.length && normal.every(({ policy }) => policy === "all"),
    );
    if (relayCheck === "available") {
      await route.click();
      await A.page.evaluate(() => {
        window.messageRoutes = [];
      });
      await sendFile(A, "relayed-attachment.txt");
      await fileShown(B, "relayed-attachment.txt");
      await until(
        A.page,
        () =>
          document
            .querySelector(".composer-route")
            ?.textContent.includes("Delivered through TURN.") &&
          !document.querySelector(".composer-route button")?.disabled,
        null,
        "attachment relay receipt",
      );
      const fileRoutes = await A.page.evaluate(() => window.messageRoutes);
      check(
        "attachment used only a TURN candidate",
        fileRoutes.length > 0 &&
          fileRoutes.every(
            ({ policy, type }) => policy === "relay" && type === "relay",
          ),
      );
    }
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
  if (relayCheck) {
    await A.page
      .getByText("Open a saved room or older invitation", { exact: true })
      .click();
    const form = A.page.locator(".room-entry details form");
    await form.getByRole("textbox").fill("friday book club");
    await form
      .getByRole("button", { name: "Open invitation", exact: true })
      .click();
    await A.page.waitForURL(address);
    await A.page.goBack();
  }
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
    .getByRole("button", { name: "Create room", exact: true })
    .click();
  await until(
    A.page,
    bodyHas,
    "Invite someone to your room",
    "A's second room",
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
    new URL(
      `../logs/newcomer-room/result${relayCheck ? "-" + relayCheck : ""}.json`,
      import.meta.url,
    ),
    JSON.stringify(report, null, 2),
  );
  await browser.close();
}
log("passed:", report.passed);
