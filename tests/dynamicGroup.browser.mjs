// bun --no-env-file tests/dynamicGroup.browser.mjs [--members=8 | --hosted-only | --catch-up-only]
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { SELF_HOSTED_WASM_PATH } from "../src/protocol/wasm.ts";
import { ROLLING_MAX_MEMBERS } from "../src/lib/rollingGroupRecords.ts";
const root = resolve(import.meta.dir, "..");
const size = Number(
  process.argv.find((arg) => arg.startsWith("--members="))?.slice(10) ?? 4,
);
assert.ok(Number.isInteger(size) && size >= 3 && size <= ROLLING_MAX_MEMBERS);
const bundle = await Bun.build({
  entrypoints: [resolve(root, "tests/dynamicGroup.fixture.ts")],
  target: "browser",
  format: "esm",
  define: { "process.env": '{"NODE_ENV":"production"}' },
});
if (!bundle.success)
  throw new Error(bundle.logs.map((l) => l.message).join(", "));
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(req) {
    const path = new URL(req.url).pathname;
    if (path === "/group.js")
      return new Response(bundle.outputs[0], {
        headers: { "content-type": "text/javascript" },
      });
    if (path === SELF_HOSTED_WASM_PATH)
      return new Response(Bun.file(resolve(root, "public", path.slice(1))), {
        headers: { "content-type": "application/wasm" },
      });
    return path === "/"
      ? new Response("<!doctype html><title>Dynamic room</title>", {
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
async function newPeer(
  groupId,
  name,
  founder = false,
  allowDirect = true,
  blockExtraIce = false,
) {
  const context = await browser.newContext();
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) throw new Error("Unexpected external request");
    requests.add(url.pathname);
    return route.continue();
  });
  const p = await context.newPage();
  p.on("websocket", () => {
    throw new Error("Unexpected signaling socket");
  });
  await p.goto(origin);
  const card = await p.evaluate(
    async (a) => {
      const api = await import("/group.js");
      const Native = window.RTCPeerConnection;
      window.pcs = [];
      window.chat = [];
      window.errors = [];
      window.RTCPeerConnection = class extends Native {
        constructor(config) {
          // A certificate inspection and the manual coordinator leg come first.
          // Extra links in this scenario have no viable candidate pair.
          super(
            a.blockExtraIce && window.pcs.length >= 2
              ? { ...config, iceTransportPolicy: "relay" }
              : config,
          );
          if (config.iceServers.length)
            throw new Error("Unexpected ICE server");
          window.pcs.push(this);
        }
      };
      if (window.pcs.length) throw Error("Import created a peer connection");
      window.room = await api.createDynamicGroup({
        ...a,
        onState: (s) => {
          window.current = s;
        },
        onMessage: (m) => window.chat.push(m),
        onError: (m) => window.errors.push(m),
      });
      return window.room.contact;
    },
    { groupId, name, founder, allowDirect, blockExtraIce },
  );
  return { p, card, context };
}
const call = (who, method, ...args) =>
  who.p.evaluate(({ method, args }) => window.room[method](...args), {
    method,
    args,
  });
const state = (who) =>
  who.p.evaluate(() => ({
    epoch: window.current.epoch,
    members: window.current.members.length,
    connected: window.current.connected.length,
    phase: window.current.phase,
    errors: window.errors,
  }));
const elapsed = (t) => Math.round(performance.now() - t);
async function ready(members, timeout = 16000) {
  try {
    await Promise.all(
      members.map((m) =>
        m.p.waitForFunction(
          (count) =>
            window.current?.phase === "ready" &&
            window.current.members.length === count &&
            window.current.connected.length === count - 1,
          members.length,
          { timeout },
        ),
      ),
    );
  } catch (e) {
    console.error(await Promise.all(members.map(state)));
    throw e;
  }
}
async function invite(host, guest) {
  const invite = await call(host, "createInvite");
  const reply = await call(guest, "answerInvite", invite, host.card);
  await assert.rejects(
    call(host, "acceptAnswer", reply, {
      ...guest.card,
      fingerprint: "00".repeat(32),
    }),
    /match/,
  );
  await call(host, "acceptAnswer", reply, guest.card);
}
async function chat(members, tag) {
  await Promise.all(members.map((m, i) => call(m, "send", tag + i)));
  for (const [i, m] of members.entries()) {
    const msgs = await m.p.evaluate(
      (tag) => window.chat.filter((m) => m.text.startsWith(tag)),
      tag,
    );
    const expected = members.flatMap((other, j) =>
      i === j ? [] : [{ from: other.card.identity, text: tag + j }],
    );
    const sort = (a, b) => a.from.localeCompare(b.from);
    assert.deepEqual(msgs.sort(sort), expected.sort(sort));
  }
  return members.length * (members.length - 1);
}
async function links(groups) {
  const counts = await Promise.all(
    groups.map((m) =>
      m.p.evaluate(
        () =>
          window.pcs.filter(
            (pc) =>
              pc.connectionState === "connected" &&
              pc.sctp?.state === "connected",
          ).length,
      ),
    ),
  );
  assert.deepEqual(
    counts,
    groups.map(() => groups.length - 1),
  );
  return counts.reduce((x, y) => x + y, 0) / 2;
}
async function hosted(blockExtraIce = false) {
  const id = crypto.randomUUID().replaceAll("-", ""),
    h = await newPeer(id, "Host", true, true),
    a = await newPeer(id, "Direct if mutual", false, true, blockExtraIce),
    b = await newPeer(
      id,
      "Via coordinator",
      false,
      blockExtraIce,
      blockExtraIce,
    );
  const wait = async (members) =>
    Promise.all(
      members.map((m) =>
        m.p.waitForFunction(
          (count) =>
            window.current?.canSend &&
            window.current.reachable.length === count - 1,
          members.length,
          { timeout: 10000 },
        ),
      ),
    );
  await invite(h, a);
  await wait([h, a]);
  await invite(h, b);
  await wait([h, a, b]);
  await Promise.all([h, a, b].map((m) => call(m, "retryLinks")));
  const delivered = await chat([h, a, b], "hosted/");
  if (blockExtraIce)
    await Promise.any(
      [a, b].map((m) =>
        m.p.waitForFunction(() => window.pcs.length > 2, null, {
          timeout: 5000,
        }),
      ),
    );
  else await a.p.waitForTimeout(800);
  const channels = await Promise.all(
    [h, a, b].map((m) =>
      m.p.evaluate(() => ({
        open: window.pcs.filter((p) => p.sctp?.state === "connected").length,
        actualDescriptions: window.pcs.filter((p) => p.localDescription).length,
        relayed: window.current.relayed.length,
      })),
    ),
  );
  assert.deepEqual(
    channels.map((c) => c.open),
    [2, 1, 1],
  );
  assert.deepEqual(
    channels.map((c) => c.relayed),
    [0, 1, 1],
  );
  if (blockExtraIce) {
    for (const p of [h, a, b]) await p.context.close();
    return {
      extraIceAttempted: true,
      physical: channels.map((c) => c.open),
      delivered,
    };
  }
  assert.deepEqual(
    channels.map((c) => c.actualDescriptions),
    [2, 1, 1],
  );
  const left = performance.now();
  await call(b, "leave");
  await ready([h, a], 12000);
  const gracefulGuestMs = elapsed(left);
  const afterLeave = await chat([h, a], "post-star-leave/");
  const c = await newPeer(id, "No extra links", false, false);
  await invite(h, c);
  await wait([h, a, c]);
  await c.context.close();
  await assert.rejects(call(a, "send", "No receiver confirmation"));
  for (const p of [h, a, b]) await p.context.close();
  return {
    physical: channels.map((c) => c.open),
    descriptionsGathered: channels.map((c) => c.actualDescriptions),
    delivered,
    gracefulGuestMs,
    afterLeave,
    unreachableCannotConfirm: true,
  };
}
async function missedCommit() {
  const id = crypto.randomUUID().replaceAll("-", "");
  const host = await newPeer(id, "Coordinator", true);
  const lagging = await newPeer(id, "Missed a certificate");
  const witness = await newPeer(id, "Witness");
  const newcomer = await newPeer(id, "New member");
  const peers = [host, lagging, witness, newcomer];
  try {
    await invite(host, lagging);
    await ready([host, lagging]);
    await invite(host, witness);
    await ready([host, lagging, witness]);
    // Drop only the coordinator's commit and catch-up reply for this recipient.
    // The witness must send the real signed history over its authenticated edge.
    for (const [member, intercept] of [
      [host, true],
      [witness, false],
    ]) {
      await member.p.evaluate(
        async ({ target, intercept }) => {
          const { DynamicGroupLink } = await import("/group.js");
          const original = DynamicGroupLink.prototype.send;
          window.fault = { missed: 0, histories: 0 };
          DynamicGroupLink.prototype.send = function (frame) {
            if (this.peer?.identity === target) {
              if (intercept && frame.kind === "commit") {
                window.fault.missed++;
                return Promise.resolve();
              }
              if (frame.kind === "history") {
                if (intercept) return Promise.resolve();
                window.fault.histories++;
              }
            }
            return original.call(this, frame);
          };
        },
        { target: lagging.card.identity, intercept },
      );
    }
    await invite(host, newcomer);
    await ready(peers);
    assert.equal(await host.p.evaluate(() => window.fault.missed), 1);
    assert.ok(await witness.p.evaluate(() => window.fault.histories > 0));
    const correctDisplays = await chat(peers, "caught-up/");
    return {
      missedCoordinatorCommit: true,
      recoveredFromMember: true,
      correctDisplays,
    };
  } finally {
    for (const peer of peers) await peer.context.close();
  }
}
async function run() {
  const id = crypto.randomUUID().replaceAll("-", ""),
    host = await newPeer(id, "Founder", true),
    members = [host],
    joinsMs = [];
  let firstChat = 0,
    preChat = 0,
    postChat = 0;
  for (let i = 1; i < size; i++) {
    const guest = await newPeer(id, "Member " + i),
      t = performance.now();
    await invite(host, guest);
    members.push(guest);
    await ready(members);
    joinsMs.push(elapsed(t));
    if (i === 1) firstChat = await chat(members, "pair/");
  }
  preChat = await chat(members, "before/");
  const before = await links(members);
  const t = performance.now();
  await host.context.close();
  const surviving = members.slice(1);
  await ready(surviving, 35000);
  const handoffMs = elapsed(t),
    ids = await Promise.all(
      surviving.map((p) => p.p.evaluate(() => window.current.coordinator)),
    );
  assert.equal(new Set(ids).size, 1);
  const next = surviving.find((m) => m.card.identity === ids[0]);
  assert.ok(next);
  assert.equal(
    next.card.identity,
    [...surviving].sort((a, b) =>
      a.card.identity.localeCompare(b.card.identity),
    )[0].card.identity,
  );
  const late = await newPeer(id, "Joined after handoff"),
    when = performance.now();
  await invite(next, late);
  surviving.push(late);
  await ready(surviving);
  const lateJoinMs = elapsed(when);
  postChat = await chat(surviving, "after/");
  const after = await links(surviving);
  const departed = surviving.find((m) => m !== next);
  const removalAt = performance.now();
  await departed.context.close();
  const remaining = surviving.filter((m) => m !== departed);
  await ready(remaining, 35000);
  assert.equal(
    await next.p.evaluate(() => window.current.coordinator),
    next.card.identity,
  );
  const removalMs = elapsed(removalAt),
    followingDisplays = await chat(remaining, "post-removal/");
  const extra = await newPeer(id, "Joined after ordinary departure");
  await invite(next, extra);
  remaining.push(extra);
  await ready(remaining);
  const postRemovalInviteDisplays = await chat(remaining, "rolling/");
  if (remaining.length < ROLLING_MAX_MEMBERS) await call(next, "createInvite");
  const gracefulAt = performance.now();
  await call(extra, "leave");
  const stayed = remaining.filter((m) => m !== extra);
  await ready(stayed, 10000);
  assert.equal(await next.p.evaluate(() => window.current.canInvite), true);
  const gracefulGuestMs = elapsed(gracefulAt),
    afterGraceful = await chat(stayed, "graceful/");
  const coordinatorAt = performance.now();
  await call(next, "leave");
  const rest = stayed.filter((m) => m !== next);
  if (rest.length >= 2) {
    await ready(rest, 10000);
    await chat(rest, "voluntary-handoff/");
  }
  const gracefulHostMs = rest.length >= 2 ? elapsed(coordinatorAt) : null;
  for (const p of remaining) await p.context.close();
  const secondId = crypto.randomUUID().replaceAll("-", ""),
    a = await newPeer(secondId, "Founder", true),
    b = await newPeer(secondId, "Last");
  await invite(a, b);
  await ready([a, b]);
  await a.context.close();
  try {
    await b.p.waitForFunction(
      () => window.current.phase === "unavailable",
      null,
      { timeout: 35000 },
    );
  } catch (e) {
    console.error(await state(b));
    throw e;
  }
  await assert.rejects(call(b, "createInvite"));
  await b.context.close();
  const hostedResult = await hosted();
  assert.deepEqual(
    [...requests].sort(),
    ["/", "/group.js", SELF_HOSTED_WASM_PATH].sort(),
  );
  return {
    chromium: browser.version(),
    members: size,
    joinsMs,
    firstTwoMemberDisplays: firstChat,
    beforeHandoff: { physicalLinks: before, correctDisplays: preChat },
    handoffMs,
    newCoordinatorAddMs: lateJoinMs,
    ordinaryDeparture: {
      removalMs,
      followingDisplays,
      postRemovalInviteDisplays,
      gracefulGuestMs,
      afterGraceful,
      gracefulHostMs,
    },
    afterHandoff: { physicalLinks: after, correctDisplays: postChat },
    substitutedReplyPinRefused: true,
    oneOfTwoCannotPromoteItself: true,
    hosted: hostedResult,
    webSockets: 0,
    externalHttp: 0,
    stunOrTurn: 0,
  };
}
let deadline;
try {
  const scenarios = process.argv.includes("--catch-up-only")
    ? missedCommit()
    : process.argv.includes("--hosted-only")
      ? (async () => ({
          optOut: await hosted(),
          blockedIce: await hosted(true),
        }))()
      : run();
  const result = await Promise.race([
    scenarios,
    new Promise((_, reject) => {
      deadline = setTimeout(
        () => reject(new Error("Incremental group fixture timeout")),
        210000,
      );
    }),
  ]);
  console.log(JSON.stringify(result, null, 2));
} finally {
  clearTimeout(deadline);
  await browser.close();
  await server.stop(true);
}
