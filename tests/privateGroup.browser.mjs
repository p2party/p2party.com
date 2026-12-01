// bun --no-env-file tests/privateGroup.browser.mjs
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { SELF_HOSTED_WASM_PATH } from "../src/protocol/wasm.ts";
const root = resolve(import.meta.dir, "..");
const entry = await Bun.build({
  entrypoints: [resolve(root, "src/lib/privateGroupTransport.ts")],
  target: "browser",
  format: "esm",
  define: { "process.env": '{"NODE_ENV":"production"}' },
});
if (!entry.success) throw new Error("Could not bundle site transport");
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === "/group.js")
      return new Response(entry.outputs[0], {
        headers: { "content-type": "text/javascript" },
      });
    if (path === SELF_HOSTED_WASM_PATH)
      return new Response(Bun.file(resolve(root, "public", path.slice(1))), {
        headers: { "content-type": "application/wasm" },
      });
    return path === "/"
      ? new Response("<!doctype html><title>Group test</title>", {
          headers: { "content-type": "text/html" },
        })
      : new Response(null, { status: 404 });
  },
});
const browser = await chromium.launch({
  args: [
    "--disable-features=WebRtcHideLocalIpsWithMdns",
    "--allow-loopback-in-peer-connection",
  ],
});
const origin = server.url.origin,
  requests = new Set();
async function newPage() {
  const context = await browser.newContext();
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) throw new Error("Unexpected external request");
    requests.add(url.pathname);
    return route.continue();
  });
  const page = await context.newPage();
  page.on("websocket", () => {
    throw new Error("Unexpected websocket");
  });
  await page.goto(origin);
  await page.evaluate(async () => {
    const Native = window.RTCPeerConnection;
    window.pcs = [];
    window.RTCPeerConnection = class extends Native {
      constructor(config) {
        const unable = window.blockExtraIce && window.pcs.length >= 2;
        super(unable ? { ...config, iceTransportPolicy: "relay" } : config);
        if (config.iceServers.length) throw new Error("Unexpected ICE service");
        window.pcs.push(this);
      }
      createDataChannel(...args) {
        const channel = super.createDataChannel(...args),
          send = channel.send.bind(channel);
        channel.send = (data) => {
          send(data);
          if (
            window.disconnectMidMessage &&
            this === window.pcs[2] &&
            data.byteLength > 8192
          ) {
            window.disconnectMidMessage = false;
            queueMicrotask(() => this.close());
          }
        };
        return channel;
      }
    };
    window.group = await import("/group.js");
    window.messages = [];
    window.topologies = [];
    window.groupStates = [];
    window.errors = [];
    window.forwarded = { records: 0, bytes: 0 };
  });
  return page;
}
const call = (p, method, ...args) =>
  p.evaluate(({ method, args }) => window.peer[method](...args), {
    method,
    args,
  });
const openLinks = (p) =>
  p.evaluate(
    () =>
      window.pcs.filter(
        (pc) =>
          pc.connectionState === "connected" && pc.sctp?.state === "connected",
      ).length,
  );
const members = ["host", "guest1", "guest2"];
async function scenario(mode) {
  const mismatch = mode === "wrong-roster",
    direct = mode === "direct" || mode === "route-loss",
    survives = mode === "direct";
  const [h, a, c, x] = await Promise.all(
    Array.from({ length: 4 }, () => newPage()),
  );
  const pages = [h, a, c, x];
  try {
    for (const page of pages)
      assert.equal(await page.evaluate(() => window.pcs.length), 0);
    const groupId = await h.evaluate(() => window.group.newPrivateGroupId());
    const cards = await Promise.all(
      pages.map((page, i) =>
        page.evaluate(
          async ({ groupId, seat, directGuests, blockExtraIce }) => {
            window.blockExtraIce = blockExtraIce;
            window.peer = await window.group.createPrivateGroup({
              groupId,
              seat,
              directGuests,
              onTopology: (t) => window.topologies.push(t),
              onStatus: (s) => window.groupStates.push(s),
              onError: (s) => window.errors.push(s),
              onMessage: (m) => window.messages.push(m),
              onForward: (s) => {
                window.forwarded = s;
              },
            });
            return window.peer.contact;
          },
          {
            groupId,
            seat: members[i] ?? "guest2",
            blockExtraIce: mode === "blocked-ice" && i === 1,
            directGuests:
              direct ||
              mode === "blocked-ice" ||
              (mode === "one-consent" && i === 1),
          },
        ),
      ),
    );
    const roster = cards.slice(0, 3),
      substitute = [cards[0], cards[1], cards[3]];
    const offers = await Promise.all(
      ["guest1", "guest2"].map((s) => call(h, "createOffer", s)),
    );
    await Promise.all([
      call(h, "pinRoster", roster),
      call(a, "pinRoster", mismatch ? substitute : roster),
      call(c, "pinRoster", roster),
    ]);
    await assert.rejects(call(x, "pinRoster", roster), /missing/);
    await call(x, "pinRoster", substitute);
    const outsiderCopy = {
      ...offers[1],
      sdp: offers[1].sdp
        .split("\r\n")
        .filter((line) => !line.startsWith("a=candidate:"))
        .join("\r\n"),
    };
    const outsiderAnswer = await call(x, "answerOffer", outsiderCopy);
    await assert.rejects(
      call(h, "acceptAnswer", "guest2", outsiderAnswer),
      /pinned/,
    );
    const answers = await Promise.all([
      call(a, "answerOffer", offers[0]),
      call(c, "answerOffer", offers[1]),
    ]);
    await Promise.all(
      answers.map((answer, i) =>
        call(h, "acceptAnswer", members[i + 1], answer),
      ),
    );
    const start = performance.now();
    const outcomes = await Promise.allSettled(
      [h, a, c].map((p) => call(p, "connect")),
    );
    const setupMs = Math.round(performance.now() - start);
    if (mismatch) {
      assert.deepEqual(
        outcomes.map((o) => o.status),
        ["rejected", "rejected", "rejected"],
      );
      for (const p of pages)
        assert.equal(
          await p.evaluate(() => window.groupStates.includes("connected")),
          false,
        );
      return { conflictingRosterRejected: true, setupMs };
    }
    if (outcomes.some((o) => o.status !== "fulfilled"))
      console.error(
        await Promise.all(
          pages.map((p) =>
            p.evaluate(() => ({
              statuses: window.groupStates,
              errors: window.errors,
              stats: window.forwarded,
            })),
          ),
        ),
      );
    assert.ok(
      outcomes.every((o) => o.status === "fulfilled"),
      "Three independently pinned members must be admitted",
    );
    if (mode === "route-loss") {
      await Promise.all([
        call(a, "send", "guest1 during upgrade"),
        call(c, "send", "guest2 during upgrade"),
      ]);
      assert.deepEqual(
        (await h.evaluate(() => window.messages)).map((m) => m.from).sort(),
        ["guest1", "guest2"],
      );
      assert.deepEqual(await a.evaluate(() => window.messages), [
        { from: "guest2", text: "guest2 during upgrade" },
      ]);
      assert.deepEqual(await c.evaluate(() => window.messages), [
        { from: "guest1", text: "guest1 during upgrade" },
      ]);
      await Promise.all(
        [h, a, c].map((p) =>
          p.evaluate(() => {
            window.messages = [];
          }),
        ),
      );
    }
    if (mode === "blocked-ice")
      await a.waitForFunction(
        () => window.pcs[2]?.signalingState === "closed",
        null,
        { timeout: 10000 },
      );
    if (direct)
      await Promise.all(
        [h, a, c].map((p) =>
          p.waitForFunction(() => window.topologies.includes("direct"), null, {
            timeout: 10000,
          }),
        ),
      );
    const upgradeMs = Math.round(performance.now() - start);
    const links = await Promise.all(pages.map(openLinks));
    assert.deepEqual(links, direct ? [2, 2, 2, 0] : [2, 1, 1, 0]);
    // Both guests have only the host's candidate descriptions in their peers.
    for (const guest of [a, c]) {
      const applied = await guest.evaluate(() =>
        window.pcs
          .filter((pc) => pc.remoteDescription)
          .map((pc) => pc.remoteDescription.type),
      );
      if (direct) assert.equal(applied.length, 2);
      else assert.deepEqual(applied, ["offer"]);
    }
    const authentication = await h.evaluate(() => window.forwarded);
    for (const [i, p] of [h, a, c].entries())
      await call(p, "send", "Message from " + members[i]);
    for (const [i, p] of [h, a, c].entries()) {
      await p.waitForFunction(
        () => window.messages.length === 2,
        {},
        { timeout: 3000 },
      );
      const messages = await p.evaluate(() => window.messages);
      const expected = members
        .filter((seat) => seat !== members[i])
        .map((seat) => ({ from: seat, text: "Message from " + seat }));
      const order = (x, y) => x.from.localeCompare(y.from);
      assert.deepEqual(messages.sort(order), expected.sort(order));
    }
    assert.deepEqual(await x.evaluate(() => window.messages), []);
    const after = await h.evaluate(() => window.forwarded);
    let afterLoss = 0,
      sustained = 0,
      bytesDuringSustained = 0;
    if (mode === "route-loss") {
      await a.evaluate(() => {
        window.disconnectMidMessage = true;
      });
      await Promise.all([
        call(a, "send", "guest1 during loss"),
        call(c, "send", "guest2 during loss"),
      ]);
      for (const p of [h, a, c])
        await p.waitForFunction(
          () => window.topologies.at(-1) === "hosted",
          null,
          { timeout: 10000 },
        );
      const byFrom = (x, y) => x.from.localeCompare(y.from);
      assert.deepEqual(
        (await h.evaluate(() => window.messages.slice(2))).sort(byFrom),
        [
          { from: "guest1", text: "guest1 during loss" },
          { from: "guest2", text: "guest2 during loss" },
        ],
      );
      assert.deepEqual(await a.evaluate(() => window.messages.slice(2)), [
        { from: "guest2", text: "guest2 during loss" },
      ]);
      assert.deepEqual(await c.evaluate(() => window.messages.slice(2)), [
        { from: "guest1", text: "guest1 during loss" },
      ]);
      afterLoss = 4;
      const beforeSustained = await h.evaluate(() => window.forwarded.bytes);
      await a.evaluate(async () => {
        for (let i = 0; i < 130; i++) await window.peer.send("sustained " + i);
      });
      for (const p of [h, c]) {
        const contents = await p.evaluate(() =>
          window.messages.filter((m) => m.text.startsWith("sustained ")),
        );
        assert.deepEqual(
          contents,
          Array.from({ length: 130 }, (_, i) => ({
            from: "guest1",
            text: "sustained " + i,
          })),
        );
      }
      sustained = 130;
      bytesDuringSustained =
        (await h.evaluate(() => window.forwarded.bytes)) - beforeSustained;
      assert.ok(bytesDuringSustained > 16 * 1024 * 1024);
    }
    await call(h, "close");
    for (const p of [a, c]) {
      await p.waitForFunction(
        (wanted) => window.groupStates.includes(wanted),
        survives ? "guest-pair" : "failed",
        { timeout: 10000 },
      );
      if (!survives) await assert.rejects(call(p, "send", "Room is closed"));
    }
    let pairDeliveries = 0;
    if (survives) {
      assert.deepEqual(await Promise.all([a, c].map(openLinks)), [1, 1]);
      await Promise.all([
        call(a, "send", "Still here from guest1"),
        call(c, "send", "Still here from guest2"),
      ]);
      for (const [i, p] of [a, c].entries()) {
        await p.waitForFunction(() => window.messages.length === 3, null, {
          timeout: 3000,
        });
        const last = await p.evaluate(() => window.messages.at(-1));
        const other = i === 0 ? "guest2" : "guest1";
        assert.deepEqual(last, {
          from: other,
          text: "Still here from " + other,
        });
        pairDeliveries++;
      }
      assert.deepEqual(after, authentication);
    }
    return {
      mode,
      setupMs,
      upgradeMs,
      physicalHostGuestGuestOutsider: links,
      authenticatedDeliveries: 6,
      forwardedBeforeChat: authentication,
      forwardedForTwoGuestTexts: {
        records: after.records - authentication.records,
        bytes: after.bytes - authentication.bytes,
      },
      closedWhenHostLeft: !survives,
      authenticatedDeliveriesAfterHostLeft: pairDeliveries,
      afterLoss,
      sustained,
      bytesDuringSustained,
    };
  } finally {
    await Promise.all(pages.map((p) => p.context().close()));
  }
}
let deadline;
try {
  const runs = await Promise.race([
    (async () => [
      await scenario("hosted"),
      await scenario("direct"),
      await scenario("one-consent"),
      await scenario("blocked-ice"),
      await scenario("route-loss"),
      await scenario("wrong-roster"),
    ])(),
    new Promise((_, reject) => {
      deadline = setTimeout(
        () => reject(new Error("Group fixture deadline")),
        65000,
      );
    }),
  ]);
  assert.deepEqual(
    [...requests].sort(),
    ["/", "/group.js", SELF_HOSTED_WASM_PATH].sort(),
  );
  console.log(JSON.stringify({ chromium: browser.version(), runs }, null, 2));
} finally {
  clearTimeout(deadline);
  await browser.close();
  await server.stop(true);
}
