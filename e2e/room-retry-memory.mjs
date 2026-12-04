// Two local, consenting browser profiles using the built website and its vendored
// SDK. The recipient backgrounds its page, then returns to receive the outbox.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";

const app = new URL(process.env.APP_URL ?? "http://127.0.0.1:5840");
const signaling = new URL(
  process.env.SIGNALING_URL ?? "ws://127.0.0.1:5841/ws",
);
for (const url of [app, signaling]) {
  assert.equal(url.hostname, "127.0.0.1");
  assert(Number(url.port) > 5000 && Number(url.port) !== 5432);
}
const capability = randomBytes(32);
const roomUrl = capability.toString("hex");
const invitation = new URL("/r/#v5." + capability.toString("base64url"), app)
  .href;
const browser = await chromium.launch({
  args: [
    "--disable-features=WebRtcHideLocalIpsWithMdns",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    "--js-flags=--expose-gc",
  ],
});
const external = [];
async function openProfile() {
  const context = await browser.newContext();
  await context.route(
    (url) => url.hostname !== "127.0.0.1",
    (route) => {
      external.push(route.request().resourceType());
      return route.abort();
    },
  );
  await context.addInitScript((url) => {
    localStorage.setItem("signalingServerUrl", JSON.stringify(url));
    localStorage.setItem("stunServerUrls", "[]");
    // Count created and collected memories; the registry never owns its target.
    const Native = WebAssembly.Memory;
    let created = 0,
      finalized = 0;
    const registry = new FinalizationRegistry(() => {
      finalized++;
    });
    WebAssembly.Memory = new Proxy(Native, {
      construct(target, args, newTarget) {
        const memory = Reflect.construct(
          target,
          args,
          newTarget === WebAssembly.Memory ? target : newTarget,
        );
        created++;
        registry.register(memory, null);
        return memory;
      },
    });
    window.liveMemories = () => created - finalized;
  }, signaling.href);
  const page = await context.newPage();
  await page.goto(invitation);
  await page
    .getByRole("button", { name: /^(?:Agree and connect|Connect)$/ })
    .click();
  return page;
}
async function until(label, check, ms = 90000) {
  const deadline = Date.now() + ms;
  do {
    if (await check()) return;
    await delay(250);
  } while (Date.now() < deadline);
  throw Error("Timed out waiting for " + label);
}
const roomStats = (page) =>
  page.evaluate(async (url) => {
    const sdk = window.p2party,
      state = sdk.store.getState();
    const room = sdk.roomSelector(state).find((row) => row.url === url);
    if (!room?.id)
      return { authenticated: false, received: 0, pending: 0, ready: 0 };
    const pending = await sdk.listPendingMessages(room.id);
    return {
      authenticated: room.peers.some(
        (peer) =>
          room.handshakeStatusByPeer?.[peer.peerId]?.status === "authenticated",
      ),
      received: room.messages.filter(
        (item) =>
          item.fromPeerId !== state.keyPair.peerId &&
          item.totalSize > 0 &&
          item.savedSize >= item.totalSize,
      ).length,
      pending: pending.length,
      ready: pending.filter(
        (item) => item.phase === "pending" && item.retryAfter <= Date.now(),
      ).length,
    };
  }, roomUrl);
async function send(page, text) {
  await page.getByRole("textbox", { name: "Message", exact: true }).fill(text);
  await page.getByRole("button", { name: "Send message", exact: true }).click();
}
const live = (page) =>
  page.evaluate(async () => {
    for (let i = 0; i < 3; i++) {
      globalThis.gc();
      await new Promise((r) => setTimeout(r, 100));
    }
    return window.liveMemories();
  });
try {
  const sender = await openProfile(),
    receiver = await openProfile();
  await until(
    "authenticated room",
    async () =>
      (await roomStats(sender)).authenticated &&
      (await roomStats(receiver)).authenticated,
  );
  const base = await live(sender);
  const cdp = await receiver.context().newCDPSession(receiver);
  await cdp.send("Debugger.enable");
  console.log(JSON.stringify({ phase: "connected", live: base }));
  for (let round = 1; round <= 2; round++) {
    const before = (await roomStats(receiver)).received;
    await cdp.send("Debugger.pause");
    try {
      for (let i = 1; i <= 32; i++) {
        await send(sender, "Room retry " + round + " / " + i);
        await delay(150);
      }
      await until(
        "32 saved retryable messages",
        async () => (await roomStats(sender)).ready === 32,
      );
      const memories = await live(sender);
      console.log(
        JSON.stringify({
          round,
          phase: "pending",
          pending: 32,
          live: memories,
        }),
      );
      // Stop on the retention regression while the renderer still has headroom.
      assert(memories <= base + 8, "Settled sends kept WebAssembly memories");
    } finally {
      await cdp.send("Debugger.resume");
    }
    await sender
      .getByRole("button", { name: "Retry pending transfers", exact: true })
      .click();
    try {
      await until(
        "every saved message delivered",
        async () =>
          (await roomStats(receiver)).received === before + 32 &&
          (await roomStats(sender)).pending === 0,
      );
      await until(
        "obsolete failure captions to clear",
        async () =>
          (await sender.getByText("Not delivered", { exact: true }).count()) ===
          0,
        10000,
      );
    } catch (error) {
      console.log(
        JSON.stringify({
          round,
          phase: "retry status",
          receiver: await roomStats(receiver),
          sender: await roomStats(sender),
          failedCaptions: await sender
            .getByText("Not delivered", { exact: true })
            .count(),
        }),
      );
      throw error;
    }

    console.log(
      JSON.stringify({
        round,
        phase: "retried",
        received: 32,
        live: await live(sender),
      }),
    );
  }
  for (let i = 1; i <= 3; i++) {
    const before = (await roomStats(receiver)).received;
    await send(sender, "Ordinary message " + i);
    await until(
      "ordinary message " + i,
      async () => (await roomStats(receiver)).received === before + 1,
    );
  }
  assert.deepEqual(external, []);
  console.log(
    JSON.stringify({
      phase: "complete",
      retried: 64,
      ordinary: 3,
      live: await live(sender),
    }),
  );
} finally {
  await browser.close();
}
