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
    window.messages = [];
    window.states = [];
    window.ice = [];
    const Native = window.RTCPeerConnection;
    window.RTCPeerConnection = class extends Native {
      constructor(config) {
        super(config);
        window.ice.push(config.iceServers);
      }
    };
    window.api = await import("/adapter.js");
    window.handlers = {
      onStatus: (s) => window.states.push(s),
      onMessage: (s) => window.messages.push(s),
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
    messages: window.messages,
    ice: window.ice,
  }));
async function run(kind) {
  const [a, b, c] = await Promise.all([page(), page(), page()]);
  const success = kind === "direct" || kind === "mixed";
  try {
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
    async function link(p, role) {
      const offer = await call(b, "createOffer", role);
      const answer = await call(p, "answerOffer", offer);
      await call(b, "acceptAnswer", role, answer);
    }
    await Promise.all([link(a, "initiator"), link(c, "responder")]);
    const at = performance.now();
    const outcomes = await Promise.allSettled([
      call(a, "connect"),
      call(c, "connect"),
    ]);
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
    await b.waitForFunction(
      () => window.states.includes("complete"),
      {},
      { timeout: 2000 },
    );
    const { stats } = await fetchState(b);
    await call(b, "close");
    await call(a, "send", "Alice after the volunteer left");
    await c.waitForFunction(
      () => window.messages.length === 1,
      {},
      { timeout: 2000 },
    );
    await call(c, "send", "Carol on the direct connection");
    await a.waitForFunction(
      () => window.messages.length === 1,
      {},
      { timeout: 2000 },
    );
    assert.deepEqual((await fetchState(a)).messages, [
      "Carol on the direct connection",
    ]);
    assert.deepEqual((await fetchState(c)).messages, [
      "Alice after the volunteer left",
    ]);
    assert.deepEqual((await fetchState(b)).stats, stats);
    assert.deepEqual((await fetchState(b)).messages, []);
    for (const p of [a, b, c])
      for (const servers of (await fetchState(p)).ice)
        assert.deepEqual(servers, []);
    return { kind, elapsedMs, ...stats, verifiedDirectMessages: 2 };
  } finally {
    await Promise.all([a, b, c].map((p) => p.context().close()));
  }
}
let deadline;
try {
  const runs = await Promise.race([
    (async () => {
      const out = [];
      for (const kind of ["direct", "mixed", "wrong-pin", "low-budget"])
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
