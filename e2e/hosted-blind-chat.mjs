// The TLS proxy maps both store names to isolated local workers.
import assert from "node:assert/strict";
import { chromium, firefox, webkit } from "playwright";
import pilot from "../vendor/rendezvous-pilot.json" with { type: "json" };
const app = new URL(process.env.APP_URL ?? "http://127.0.0.1:5379").origin;
const loopback = process.env.BLIND_HOSTED_LOOPBACK_PORT;
const joinDelay = Number(process.env.BLIND_JOIN_DELAY_MS ?? 5000);
assert(Number.isInteger(joinDelay) && joinDelay >= 0 && joinDelay <= 95000);
if (
  !/^\d{4,5}$/.test(loopback ?? "") ||
  Number(loopback) <= 5000 ||
  Number(loopback) > 65535 ||
  new URL(app).hostname !== "127.0.0.1" ||
  Number(new URL(app).port) <= 5000
)
  throw Error("Use a loopback site and BLIND_HOSTED_LOOPBACK_PORT above 5000.");
const rules = pilot.stores
  .map((s) => "MAP " + new URL(s).hostname + ":443 127.0.0.1:" + loopback)
  .join(",");
const engines = { chromium, firefox, webkit };
const hostEngine = process.env.BROWSER ?? "chromium";
const guestEngine = process.env.BLIND_GUEST_BROWSER ?? hostEngine;
const localStun = process.env.BLIND_HOSTED_LOOPBACK_STUN_PORT;
if (
  localStun !== undefined &&
  (!loopback ||
    !/^\d{4,5}$/.test(localStun) ||
    Number(localStun) <= 5000 ||
    Number(localStun) > 65535)
)
  throw Error(
    "The STUN fixture requires the loopback website and a local port above 5000.",
  );
assert(engines[hostEngine] && engines[guestEngine]);
if (loopback && [hostEngine, guestEngine].some((name) => name !== "chromium"))
  throw Error("The local hosted fixture uses Chromium's hostname mapping.");
const browsers = new Map();
async function visitor(width, name) {
  if (!browsers.has(name))
    browsers.set(
      name,
      await engines[name].launch({
        args: loopback
          ? [
              "--host-resolver-rules=" + rules,
              "--no-proxy-server",
              "--allow-loopback-in-peer-connection",
              "--disable-features=WebRtcHideLocalIpsWithMdns",
            ]
          : [],
      }),
    );
  const context = await browsers.get(name).newContext({
    viewport: { width, height: 844 },
    ignoreHTTPSErrors: Boolean(loopback),
  });
  if (loopback)
    await context.grantPermissions(["local-network-access"], { origin: app });
  if (localStun) {
    await context.addInitScript((port) => {
      const PeerConnection = RTCPeerConnection;
      window.RTCPeerConnection = class extends PeerConnection {
        constructor(configuration) {
          super({
            ...configuration,
            iceServers: configuration?.iceServers?.map((server) => ({
              ...server,
              urls: [server.urls]
                .flat()
                .map((url) =>
                  url === "stun:stun.p2party.com:3478"
                    ? "stun:127.0.0.1:" + port
                    : url,
                ),
            })),
          });
        }
      };
    }, localStun);
  }
  const page = await context.newPage(),
    requests = [],
    statuses = [],
    timings = [];
  // Optional test-only diagnostics. Record state names and candidate types, never
  // candidate addresses, SDP, certificates, or invitation material.
  if (process.env.BLIND_RTC_DIAGNOSTICS === "1")
    await page.addInitScript(() => {
      window.blindRtc = [];
      const observed = new WeakSet();
      const proto = RTCPeerConnection.prototype;
      const local = proto.setLocalDescription;
      proto.setLocalDescription = function (...args) {
        if (!observed.has(this)) {
          observed.add(this);
          const record = (event) => {
            if (window.blindRtc.length < 60)
              window.blindRtc.push([
                Date.now(),
                event.type,
                this.signalingState,
                this.iceGatheringState,
                this.iceConnectionState,
                this.connectionState,
                event.candidate?.type ?? null,
              ]);
          };
          for (const name of [
            "signalingstatechange",
            "icegatheringstatechange",
            "iceconnectionstatechange",
            "connectionstatechange",
            "icecandidate",
          ])
            this.addEventListener(name, record);
          record({ type: "local-description" });
        }
        return local.apply(this, args);
      };
    });
  // Only named phases cross the browser boundary. Never collect SDP, addresses,
  // invite links, bearer tokens or message contents.
  await page.addInitScript(() => {
    window.blindTimings = {};
    const phases = [
      ["Looking for the other browser", "discovery"],
      ["Found the other browser", "identity"],
      ["Invitation verified", "exchange"],
      ["Opening the direct connection", "route"],
      ["Direct connection open", "certificate"],
      ["Certificate verified", "handshake"],
      ["Connected. Messages", "authenticated"],
    ];
    new MutationObserver(() => {
      const status =
        document.querySelector("#blind-chat [role=status]")?.textContent ?? "";
      const phase = phases.find(([prefix]) => status.startsWith(prefix))?.[1];
      if (phase && !(phase in window.blindTimings))
        window.blindTimings[phase] = Date.now();
    }).observe(document, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
  page.on("request", (r) => {
    const u = new URL(r.url());
    if (pilot.stores.includes(u.origin))
      requests.push({ origin: u.origin, path: u.pathname });
  });
  page.on("response", (r) => {
    const u = new URL(r.url());
    if (pilot.stores.includes(u.origin) && r.status() >= 400)
      statuses.push([
        u.hostname,
        u.pathname.split("/").slice(0, 3).join("/"),
        r.status(),
      ]);
  });
  page.on("requestfinished", (r) => {
    const u = new URL(r.url());
    if (!pilot.stores.includes(u.origin)) return;
    const stage = u.pathname.includes("/.well-known/")
      ? "descriptor"
      : u.pathname === "/service/reserve"
        ? "reserve"
        : u.pathname === "/service/meet"
          ? "meet"
          : "store";
    const ms = r.timing().responseEnd;
    if (ms >= 0) timings.push({ stage, ms });
  });
  return {
    context,
    page,
    view: page.locator("#blind-chat"),
    requests,
    statuses,
    timings,
  };
}
async function checkConcurrentRooms(roomCount) {
  assert(
    loopback && ["127.0.0.1", "localhost"].includes(new URL(app).hostname),
    "Capacity measurements require local stores and a local app",
  );
  assert(Number.isSafeInteger(roomCount) && roomCount >= 1 && roomCount <= 16);
  // Start one browser before opening its isolated contexts concurrently.
  const bookingPage = async () => {
    const v = await visitor(900, "chromium");
    await v.page.goto(app + "/blind-chat/");
    return v;
  };
  const makeLink = (v) =>
    v.view.getByRole("button", { name: "Create free invite link" }).click();
  const connect = (v) =>
    v.view.getByRole("button", { name: "Connect to peer" }).click();
  const overflow = await bookingPage();
  const pairs = await Promise.all(
    Array.from({ length: roomCount }, async () => {
      const host = await bookingPage();
      await makeLink(host);
      const link = await host.view
        .getByLabel("Private invitation")
        .inputValue();
      const guest = await visitor(390, "chromium");
      await guest.page.goto(link);
      return [host, guest];
    }),
  );
  const denied = overflow.page.waitForResponse((r) =>
    r.url().endsWith("/service/reserve"),
  );
  await makeLink(overflow);
  assert.equal((await denied).status(), 429);
  await overflow.view
    .getByText("All introductions are in use. Try again when a place opens.")
    .waitFor();
  const start = performance.now();
  const authenticatedMs = await Promise.all(
    pairs.map(async (pair) => {
      await Promise.all(pair.map(connect));
      await Promise.all(
        pair.map((v) =>
          v.view
            .getByLabel("Message", { exact: true })
            .waitFor({ timeout: 55000 }),
        ),
      );
      return Math.round(performance.now() - start);
    }),
  );
  const exchange = async (round) => {
    await Promise.all(
      pairs.map(async (pair, i) => {
        for (const [from, to] of [
          [0, 1],
          [1, 0],
        ]) {
          const message = `Room ${i + 1}, peer ${from + 1}, round ${round}`;
          await pair[from].view
            .getByLabel("Message", { exact: true })
            .fill(message);
          await pair[from].view
            .getByRole("button", { name: "Send", exact: true })
            .click();
          await pair[to].view
            .getByRole("list", { name: "Conversation" })
            .getByText("Peer " + message, { exact: true })
            .waitFor({ timeout: 8000 });
        }
      }),
    );
  };
  await exchange(1);
  const firstDeliveryMs = Math.round(performance.now() - start);
  await new Promise((resolve) =>
    setTimeout(resolve, Math.max(0, 40000 - (performance.now() - start))),
  );
  await exchange(2);
  const secondDeliveryMs = Math.round(performance.now() - start);
  const visitors = pairs.flat();
  await Promise.all(
    visitors.map((v) =>
      v.view
        .getByText("Connected. The introduction is complete.", { exact: true })
        .waitFor({ timeout: 30000 }),
    ),
  );
  const storeRequests = () => visitors.map((v) => v.requests.length);
  const stopped = storeRequests();
  await makeLink(overflow);
  const fifth = await visitor(390, "chromium");
  await fifth.page.goto(
    await overflow.view.getByLabel("Private invitation").inputValue(),
  );
  await Promise.all([overflow, fifth].map(connect));
  await Promise.all(
    [overflow, fifth].map((v) =>
      v.view.getByLabel("Message", { exact: true }).waitFor({ timeout: 55000 }),
    ),
  );
  pairs.push([overflow, fifth]);
  await exchange(3);
  assert.deepEqual(
    storeRequests(),
    stopped,
    "A previously introduced browser contacted a store again",
  );
  console.log(
    JSON.stringify({
      initialRooms: roomCount,
      participantsAtCapacity: roomCount * 2,
      overflowStatus: 429,
      authenticatedMs,
      firstDeliveryMs,
      secondDeliveryMs,
      continuingRooms: pairs.length,
      allRoomsDeliveredMs: Math.round(performance.now() - start),
      additionalStoreRequestsOnOldChats: 0,
    }),
  );
}

async function checkPair() {
  const host = await visitor(1024, hostEngine),
    guest = await visitor(390, guestEngine);
  await host.page.goto(app);
  await host.page
    .getByRole("link", { name: /How browsers find each other/ })
    .click();
  await host.page
    .getByRole("link", { name: "Open blind chat", exact: true })
    .click();
  assert.equal(await host.view.getByLabel("First store").isVisible(), false);
  assert.equal(host.requests.length, 0);
  const before = performance.now();
  await host.view
    .getByRole("button", { name: "Create free invite link", exact: true })
    .click();
  const invitation = host.view.getByLabel("Private invitation");
  try {
    await invitation.waitFor({ timeout: 18000 });
  } catch {
    throw Error(
      "Setup: " +
        (await host.view.getByRole("status").allTextContents()).join(" ") +
        " " +
        JSON.stringify(host.statuses),
    );
  }
  const setupMs = Math.round(performance.now() - before);
  const link = await invitation.inputValue();
  assert(new URL(link).hash.startsWith("#blind-v3&"));
  await guest.page.goto(link);
  await guest.view.getByRole("button", { name: "Connect to peer" }).waitFor();
  assert.equal(new URL(guest.page.url()).hash, "");
  assert.equal(guest.requests.length, 0);
  const [early, late] =
    process.env.BLIND_GUEST_FIRST === "1" ? [guest, host] : [host, guest];
  const connect = (v) =>
    v.view.getByRole("button", { name: "Connect to peer" }).click();
  const waiting = early.page.waitForResponse(
    (r) => r.url().endsWith("/service/meet") && r.status() === 200,
  );
  await connect(early);
  assert.equal((await (await waiting).json()).waiting, true);
  await new Promise((resolve) => setTimeout(resolve, joinDelay));
  assert.equal(
    early.requests.some((r) => r.path.startsWith("/p2party/prototype-v1/")),
    false,
    "Waiting alone consumed store traffic",
  );
  const start = performance.now();
  const clickedAt = Date.now();
  const milestones = () =>
    Promise.all(
      [host, guest].map(async (v) => {
        const times = await v.page.evaluate(() => window.blindTimings);
        return Object.fromEntries(
          Object.entries(times).map(([k, t]) => [k, t - clickedAt]),
        );
      }),
    );
  await connect(late);
  try {
    await Promise.all(
      [host, guest].map((v) =>
        v.view
          .getByLabel("Message", { exact: true })
          .waitFor({ timeout: 55000 }),
      ),
    );
  } catch {
    throw Error(
      "Connect: " +
        (
          await Promise.all(
            [host, guest].map((v) =>
              v.view.getByRole("status").allTextContents(),
            ),
          )
        )
          .flat()
          .join(" / ") +
        " HTTP " +
        JSON.stringify([...host.statuses, ...guest.statuses].slice(0, 8)) +
        " phases " +
        JSON.stringify(await milestones()) +
        " RTC " +
        JSON.stringify(
          await Promise.all(
            [host, guest].map((v) =>
              v.page.evaluate(
                (start) =>
                  (window.blindRtc ?? []).map(([t, ...values]) => [
                    t - start,
                    ...values,
                  ]),
                clickedAt,
              ),
            ),
          ),
        ),
    );
  }
  const authenticatedMs = Math.round(performance.now() - start);
  for (const [sender, recipient, message] of [
    [host, guest, "Meet at dusk"],
    [guest, host, "See you there"],
  ]) {
    await sender.view.getByLabel("Message", { exact: true }).fill(message);
    await sender.view
      .getByRole("button", { name: "Send", exact: true })
      .click();
    await recipient.view
      .getByRole("list", { name: "Conversation" })
      .getByText(message)
      .waitFor({ timeout: 10000 });
  }
  const bothMessagesMs = Math.round(performance.now() - start);
  const phases = await milestones();
  for (const v of [host, guest]) {
    assert.equal(
      new Set(
        v.requests
          .filter((r) => r.path.startsWith("/p2party/prototype-v1/"))
          .map((r) => r.origin),
      ).size,
      2,
    );
    assert.equal(
      await v.view.getByRole("button", { name: "Add one minute" }).count(),
      0,
    );
    assert(
      await v.page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  }
  if (process.env.BLIND_VERIFY_EXPIRY === "1") {
    await Promise.all(
      [host, guest].map((v) =>
        v.view
          .getByText("Connected. The introduction is complete.", {
            exact: true,
          })
          .waitFor({ timeout: 68000 }),
      ),
    );
    const storeRequests = [host.requests.length, guest.requests.length];
    for (const [sender, recipient, message] of [
      [host, guest, "Still here after the introduction"],
      [guest, host, "So am I"],
    ]) {
      await sender.view.getByLabel("Message", { exact: true }).fill(message);
      await sender.view
        .getByRole("button", { name: "Send", exact: true })
        .click();
      await recipient.view
        .getByRole("list", { name: "Conversation" })
        .getByText(message)
        .waitFor({ timeout: 8000 });
    }
    assert.deepEqual(
      [host.requests.length, guest.requests.length],
      storeRequests,
    );
    console.log(
      "Both peers exchanged messages after the introduction expired with zero further store requests.",
    );
  }
  await host.view
    .getByRole("button", { name: "End chat", exact: true })
    .click();
  if (process.env.BLIND_VERIFY_EXPIRY === "1") {
    await guest.view
      .getByRole("button", { name: "Start a new chat", exact: true })
      .click({ timeout: 20000 });
  } else {
    await guest.view
      .getByRole("button", { name: /End chat|Discard invitation/ })
      .click();
  }
  const timings = [...host.timings, ...guest.timings],
    http = {};
  for (const stage of ["descriptor", "reserve", "meet", "store"]) {
    const samples = timings
      .filter((x) => x.stage === stage)
      .map((x) => x.ms)
      .sort((a, b) => a - b);
    if (samples.length)
      http[stage] = {
        requests: samples.length,
        medianMs: Math.round(samples[Math.floor((samples.length - 1) / 2)]),
        p95Ms: Math.round(samples[Math.ceil(samples.length * 0.95) - 1]),
      };
  }
  console.log(
    JSON.stringify({
      stores: 2,
      peers: 2,
      hostEngine,
      guestEngine,
      joinDelay,
      setupMs,
      authenticatedMs,
      bothMessagesMs,
      windowMs: pilot.windowMs,
      storeEnvironment: loopback ? "loopback" : "public",
      http,
      phases,
      reads: Object.fromEntries(
        ["window", "chunk", "checkpoint"].map((kind) => [
          kind,
          [...host.requests, ...guest.requests].filter((r) =>
            r.path.startsWith("/p2party/prototype-v1/" + kind + "/"),
          ).length,
        ]),
      ),
    }),
  );
  if (loopback) {
    await host.view
      .getByText("Try paying with test P2PARTY", { exact: true })
      .click();
    const payment = host.view.getByRole("button", {
      name: "Continue to checkout",
    });
    assert(await payment.isVisible());
    await host.view.getByText("Use your own servers", { exact: true }).click();
    assert.equal(await payment.isVisible(), false);
    assert(
      await host.view
        .getByRole("button", { name: "Verify servers and create link" })
        .isVisible(),
    );
    await host.view
      .getByText("Try paying with test P2PARTY", { exact: true })
      .click();
    const max = host.view.getByLabel("Your spending limit");
    const initial = host.requests.length;
    await max.fill("0");
    await host.view
      .getByRole("button", { name: "Continue to checkout" })
      .click();
    await host.view
      .getByText(
        "This option costs 1 test P2PARTY. Set your limit to at least 1 or create a free link.",
      )
      .waitFor();
    assert.equal(host.requests.length, initial);
    await max.fill("1");
    await host.view
      .getByRole("button", { name: "Continue to checkout" })
      .click();
    const pay = host.view.getByRole("link", {
      name: "Review payment in wallet",
    });
    try {
      await pay.waitFor();
    } catch (cause) {
      const feedback = await host.view.getByRole("status").allTextContents();
      throw Error("Local wallet checkout: " + feedback.join(" "), { cause });
    }
    const walletPromise = host.context.waitForEvent("page");
    await pay.click();
    const wallet = await walletPromise;
    await wallet
      .getByRole("heading", { name: "Restore your wallet", exact: true })
      .waitFor();
    assert.equal(new URL(wallet.url()).hash, "#restore");
    const { prepareNewWallet } = await import("../wallet/browser/core.mjs");
    const kit = await prepareNewWallet(1);
    await wallet.locator("#archive").setInputFiles({
      name: "local-fixture.jwe",
      mimeType: "application/octet-stream",
      buffer: Buffer.from(kit.archive),
    });
    await wallet.locator("#code").fill(kit.getRecoveryCode());
    await wallet.locator("#open").click();
    const field = wallet.locator("#payer-request");
    await field.waitFor();
    assert.equal(JSON.parse(await field.inputValue()).weight, "0x1");
    assert.equal(
      await wallet.locator("#payment-panel").evaluate((e) => e.open),
      true,
    );
    kit.cancel();
    console.log(
      "The maximum rejected the quote at zero. Restoring a disposable wallet opened the one-unit request for review.",
    );
  }
}

try {
  if (process.env.BLIND_CAPACITY_ROOMS)
    await checkConcurrentRooms(Number(process.env.BLIND_CAPACITY_ROOMS));
  else await checkPair();
} finally {
  await Promise.all([...browsers.values()].map((browser) => browser.close()));
}
