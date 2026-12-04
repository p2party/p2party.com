// Opt-in local test. Run: bun --no-env-file tests/volunteerTransport.browser.mjs
// The coordinator hands over only the public contact cards and manual descriptions.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { SELF_HOSTED_WASM_PATH } from "../src/protocol/wasm.ts";
const root = resolve(import.meta.dir, "..");
const bundle = await Bun.build({
  entrypoints: [resolve(root, "src/lib/volunteerTransport.ts")],
  target: "browser",
  format: "esm",
  define: { "process.env": '{"NODE_ENV":"production"}' },
});
if (!bundle.success) throw new Error("Could not bundle site transport");
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === "/adapter.js")
      return new Response(bundle.outputs[0], {
        headers: { "content-type": "text/javascript" },
      });
    if (path === SELF_HOSTED_WASM_PATH)
      return new Response(Bun.file(resolve(root, "public", path.slice(1))), {
        headers: { "content-type": "application/wasm" },
      });
    if (path === "/")
      return new Response("<!doctype html><title>Volunteer test</title>", {
        headers: { "content-type": "text/html" },
      });
    return new Response(null, { status: 404 });
  },
});
const browser = await chromium.launch({
  args: [
    "--disable-features=WebRtcHideLocalIpsWithMdns",
    "--allow-loopback-in-peer-connection",
  ],
});
const origin = server.url.origin;
const routes = new Set();
async function page() {
  const context = await browser.newContext();
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    routes.add(url.pathname);
    return route.continue();
  });
  const p = await context.newPage();
  await p.goto(origin);
  await p.evaluate(async () => {
    window.stats = { bytes: 0, frames: 0 };
    window.states = [];
    window.ice = [];
    const Native = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends Native {
      constructor(config) {
        assertNoLookup(config);
        super(config);
        window.ice.push(config.iceServers);
      }
    };
    function assertNoLookup(config) {
      if (config.iceServers?.length)
        throw new Error("The volunteer connection configured an ICE service.");
    }
    window.api = await import("/adapter.js");
    window.handlers = {
      // Older callers could opt into STUN before receiving a room policy.
      useStun: true,
      onStatus: (s) => window.states.push(s),
      onStats: (s) => {
        window.stats = s;
      },
    };
  });
  return p;
}
const call = (p, method, ...args) =>
  p.evaluate(({ method, args }) => window.peer[method](...args), {
    method,
    args,
  });
const fetchState = (p) =>
  p.evaluate(() => ({
    stats: window.stats,
    states: window.states,
    ice: window.ice,
  }));
async function run(kind) {
  const [a, b, c] = await Promise.all([page(), page(), page()]);
  const delayed = kind === "late-answer" || kind === "unanswered";
  const success =
    kind === "direct" || kind === "mixed" || kind === "late-answer";
  try {
    if (delayed) await Promise.all([a.clock.install(), c.clock.install()]);
    for (const p of [a, b, c]) assert.deepEqual((await fetchState(p)).ice, []);
    if (kind === "direct")
      assert.deepEqual([...routes].sort(), ["/", "/adapter.js"]);
    await b.evaluate(
      (budget) => {
        window.peer = window.api.createVolunteerRelay({
          ...window.handlers,
          maxBytes: budget,
        });
      },
      kind === "low-budget" ? 1 : undefined,
    );
    async function endpoint(p, role, signingSuite) {
      return p.evaluate(
        async ({ role, signingSuite }) => {
          window.peer = await window.api.createVolunteerEndpoint({
            role,
            signingSuite,
            ...window.handlers,
          });
          return window.peer.contact;
        },
        { role, signingSuite },
      );
    }
    const [alice, carol] = await Promise.all([
      endpoint(a, "initiator", kind === "mixed" ? "ML-DSA-65" : "Ed25519"),
      endpoint(
        c,
        "responder",
        kind === "mixed" ? "SLH-DSA-SHA2-192s" : "Ed25519",
      ),
    ]);
    assert.notEqual(alice.identity, carol.identity);
    if (kind === "mixed") {
      assert.match(alice.identity, /^01[0-9a-f]{64}$/);
      assert.match(carol.identity, /^02[0-9a-f]{64}$/);
    }
    const pinned = { ...carol };
    if (kind === "wrong-pin")
      pinned.identity =
        (carol.identity[0] === "f" ? "e" : "f") + carol.identity.slice(1);
    await Promise.all([call(a, "pinPeer", pinned), call(c, "pinPeer", alice)]);
    async function answer(p, role) {
      const offer = await call(b, "createOffer", role);
      return [role, await call(p, "answerOffer", offer)];
    }
    const answers = await Promise.all([
      answer(a, "initiator"),
      answer(c, "responder"),
    ]);
    if (!delayed)
      await Promise.all(
        answers.map((value) => call(b, "acceptAnswer", ...value)),
      );
    const at = performance.now();
    const pending = Promise.allSettled([
      a.evaluate(async () => {
        window.exchange = await window.peer.connect();
      }),
      c.evaluate(async () => {
        window.exchange = await window.peer.connect();
      }),
    ]);
    if (delayed) {
      for (const guest of [a, c]) {
        await guest.waitForFunction(() =>
          window.states.includes("contacting-volunteer"),
        );
        await guest.clock.fastForward(21_000);
        assert.equal(
          (await fetchState(guest)).states.at(-1),
          "volunteer-unconfirmed",
        );
      }
      if (kind === "unanswered") {
        // No reply was accepted and the helper path never opened. Only the
        // offer's real deadline ends the guest's chance of accepting a late reply.
        await Promise.all([a, c].map((p) => p.clock.fastForward(10 * 60_000)));
        assert.ok(
          (await pending).every(
            (o) =>
              o.status === "rejected" && String(o.reason).includes("expired"),
          ),
        );
        for (const guest of [a, c])
          assert.equal((await fetchState(guest)).states.at(-1), "expired");
        return { kind };
      }
      await call(b, "acceptAnswer", ...answers[0]);
      await a.waitForFunction(() =>
        window.states.includes("waiting-for-person"),
      );
      // Human time spent pasting the second reply doesn't consume the
      // authentication timeout. The first guest knows their own link opened.
      await a.clock.fastForward(31_000);
      assert.equal((await fetchState(a)).states.at(-1), "waiting-for-person");
      assert.equal(
        (await fetchState(c)).states.at(-1),
        "volunteer-unconfirmed",
      );
      await call(b, "acceptAnswer", ...answers[1]);
    }
    const outcomes = await pending;
    const elapsedMs = Math.round(performance.now() - at);
    if (!success) {
      assert.deepEqual(
        outcomes.map((o) => o.status),
        ["rejected", "rejected"],
      );
      if (kind === "low-budget")
        assert.equal((await fetchState(b)).stats.bytes, 0);
      for (const p of [a, b, c])
        assert.ok((await fetchState(p)).states.includes("failed"));
      return { kind, elapsedMs };
    }
    assert.ok(
      outcomes.every((o) => o.status === "fulfilled"),
      "Both endpoint sessions must authenticate and open",
    );
    await a.evaluate(() => window.exchange.send("signed room invitation"));
    assert.equal(
      await c.evaluate(() => window.exchange.receive()),
      "signed room invitation",
    );
    await c.evaluate(() => window.exchange.send("signed membership reply"));
    assert.equal(
      await a.evaluate(() => window.exchange.receive()),
      "signed membership reply",
    );
    await b.waitForFunction(
      () => window.states.includes("complete"),
      {},
      { timeout: 5000 },
    );
    const { stats } = await fetchState(b);
    await assert.rejects(a.evaluate(() => window.exchange.send("extra")));
    await call(b, "close");
    for (const p of [a, b, c])
      for (const servers of (await fetchState(p)).ice)
        assert.deepEqual(servers, []);
    return { kind, elapsedMs, ...stats, encryptedAdmissionMessages: 2 };
  } finally {
    await Promise.all([a, b, c].map((p) => p.context().close()));
  }
}
let deadline;
try {
  const runs = await Promise.race([
    (async () => {
      const out = [];
      for (const kind of [
        "direct",
        "late-answer",
        "unanswered",
        "mixed",
        "wrong-pin",
        "low-budget",
      ])
        out.push(await run(kind));
      return out;
    })(),
    new Promise((_, reject) => {
      deadline = setTimeout(
        () => reject(new Error("Fixture deadline")),
        65_000,
      );
    }),
  ]);
  assert.deepEqual(
    [...routes].sort(),
    ["/", "/adapter.js", SELF_HOSTED_WASM_PATH].sort(),
  );
  console.log(JSON.stringify({ chromium: browser.version(), runs }, null, 2));
} finally {
  clearTimeout(deadline);
  await browser.close();
  await server.stop(true);
}
