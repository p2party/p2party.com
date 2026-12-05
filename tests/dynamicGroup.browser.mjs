// bun --no-env-file tests/dynamicGroup.browser.mjs [--members=8 | --hosted-only | --catch-up-only | --seats]
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox } from "playwright";
import { SELF_HOSTED_WASM_PATH } from "../src/protocol/wasm.ts";

const root = resolve(import.meta.dir, "..");
const size = Number(
  process.argv.find((arg) => arg.startsWith("--members="))?.slice(10) ?? 4,
);
assert.ok(Number.isInteger(size) && size >= 3 && Number.isSafeInteger(size));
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
const firefoxHost = process.argv.includes("--firefox-host")
  ? await firefox.launch({
      firefoxUserPrefs: {
        "media.peerconnection.ice.obfuscate_host_addresses": false,
        "media.peerconnection.ice.loopback": true,
      },
    })
  : undefined;
const origin = server.url.origin,
  requests = new Set();
// Only the blind-relay scenario uses the test envelopes and their stock hook.
const fakeEnvelopes = process.argv.includes("--envelopes");
async function newPeer(
  groupId,
  name,
  founder = false,
  allowDirect = true,
  blockExtraIce = false,
  autoFixture = false,
  failScout = false,
  signingSuite,
  durable = false,
) {
  const context = await (
    founder && firefoxHost ? firefoxHost : browser
  ).newContext();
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
  // Also run again after a reload, with `restore`, as the page does.
  const init = async (a) => {
      const api = await import("/group.js");
      window.blocked = new Set();
      window.groupEdges = new Map();
      window.probes = { nonces: new Set(), loss: new Set(), alive: new Set() };
      // Signed disconnect observations carried with pause proposals.
      window.observations = { sent: [], seen: [] };
      window.stockRequests = [];
      // Sealed records seen on this browser's links, and the plaintexts that
      // must never appear inside them.
      window.marks = [];
      window.sealedLog = [];
      window.sentKinds = {};
      const utf8 = new TextEncoder();
      const plaintext = (bytes) =>
        window.marks.some((mark) => {
          const needle = utf8.encode(mark);
          outer: for (let i = 0; i + needle.length <= bytes.length; i++) {
            for (let j = 0; j < needle.length; j++)
              if (bytes[i + j] !== needle[j]) continue outer;
            return true;
          }
          return false;
        });
      const note = (direction, peer, frame) => {
        if (frame.kind !== "group-text" && frame.kind !== "group-file") return;
        window.sealedLog.push({
          at: Math.round(performance.now()),
          direction,
          peer,
          author: frame.author,
          envelope: frame.envelope,
          capsules: (frame.capsules ?? []).map(([name]) => name),
          targets: frame.targets ?? null,
          plaintext: !!frame.bytes && plaintext(frame.bytes),
        });
      };
      const accept = api.DynamicGroupLink.prototype.accept,
        send = api.DynamicGroupLink.prototype.send;
      api.DynamicGroupLink.prototype.accept = function (
        contact,
        description,
        type,
      ) {
        if (window.blocked.has(contact.identity))
          return Promise.reject(Error("This test network path was cut."));
        window.groupEdges.set(contact.identity, this);
        if (!this.observed) {
          this.observed = true;
          const frame = this.callbacks.frame;
          this.callbacks.frame = (edge, item) => {
            // A test can make this tab miss every group text for a while.
            if (window.dropTexts && item.kind === "group-text") return;
            note("in", edge.peer?.identity, item);
            if (item.kind === "propose" && item.observation)
              window.observations.seen.push({
                from: edge.peer?.identity,
                observer: item.observation.observer,
                departed: item.observation.departed,
              });
            return frame(edge, item);
          };
        }
        return accept.call(this, contact, description, type);
      };
      api.DynamicGroupLink.prototype.send = function (frame) {
        if (frame.kind === "probe-check")
          window.probes.nonces.add(frame.probe.nonce);
        if (frame.kind === "probe-loss")
          window.probes.loss.add(frame.answer.nonce);
        if (frame.kind === "probe-alive")
          window.probes.alive.add(frame.answer.nonce);
        window.sentKinds[frame.kind] = (window.sentKinds[frame.kind] ?? 0) + 1;
        if (frame.kind === "propose" && frame.observation)
          window.observations.sent.push(frame.observation.departed);
        // How many prekeys this tab still held when it asked for more.
        if (frame.kind === "group-advert-request")
          window.stockRequests.push(frame.held);
        note("out", this.peer?.identity, frame);
        return send.call(this, frame);
      };
      const Native = window.RTCPeerConnection;
      window.pcs = [];
      window.manualOffers = [];
      window.extraIce = { armed: false, local: 0, assisted: 0 };
      window.chat = [];
      window.files = [];
      window.errors = [];
      window.RTCPeerConnection = class extends Native {
        constructor(config) {
          // A certificate inspection and the manual coordinator leg come first.
          // Extra links in this scenario have no viable candidate pair.
          const wantsHelp = config.iceServers.length > 0;
          let settings = config;
          if (a.autoFixture) {
            // Preserve the application's local-first policy while replacing its
            // configured network helper with an allowed local candidate pair.
            // This measures retry behavior, not a public NAT traversal rate.
            settings = { ...config, iceServers: [] };
            if (window.extraIce.armed) {
              if (wantsHelp) window.extraIce.assisted++;
              else {
                window.extraIce.local++;
                settings.iceTransportPolicy = "relay";
              }
            }
            if (
              a.failScout === "empty" &&
              window.pcs.length === 1 &&
              !wantsHelp
            )
              settings.iceTransportPolicy = "relay";
          } else if (a.blockExtraIce && window.pcs.length >= 2)
            settings = { ...config, iceTransportPolicy: "relay" };
          super(settings);
          if (!a.autoFixture && config.iceServers.length)
            throw new Error("Unexpected ICE server");
          window.pcs.push(this);
        }
        async setRemoteDescription(description) {
          await super.setRemoteDescription(description);
          if (!window.extraIce.armed && description.type === "offer")
            window.manualOffers.push(this);
        }
        createDataChannel(...args) {
          const channel = super.createDataChannel(...args);
          if (a.failScout === "failed" && window.pcs[1] === this)
            queueMicrotask(() => channel.dispatchEvent(new Event("error")));
          return channel;
        }
      };
      if (window.pcs.length) throw Error("Import created a peer connection");
      if (a.signingSuite) {
        const created = await api.createRecoverableIdentity({
          signingSuite: a.signingSuite,
        });
        const restored = await api.restoreIdentityFromMnemonic(
          created.mnemonic,
          undefined,
          a.signingSuite,
        );
        if (
          restored.publicKey !== created.publicKey ||
          api.identityAlgorithm(restored.publicKey) !== a.signingSuite
        )
          throw Error("The recovered named-room identity did not match.");
        window.namedKey = restored.publicKey;
      }
      // The real SDK envelopes, except for the scenario that withholds a
      // member's prekeys through the test implementation's control hook.
      window.envelopeStats = api.newFakeStats();
      window.envelopeControl = { hidden: new Set() };
      window.pausedSeats = async () =>
        (
          (await api.verifyRollingChain(window.room.checkpoint().chain))
            .paused ?? []
        ).map((m) => m.identity);
      window.digestOf = async (identity) => {
        const view = await api.verifyRollingChain(
          window.room.checkpoint().chain,
        );
        return (await api.memberDigest(view.anchor, identity)).hex;
      };
      let restored;
      if (a.restore) {
        const handoff = api.takeGroupHandoff();
        if (!handoff) throw Error("No saved handoff after reload");
        const saved = await api.GroupReload.restore(handoff);
        window.vault = saved.vault;
        restored = {
          identity: saved.identity,
          certificate: saved.certificate,
          state: handoff.state,
        };
      }
      window.room = await api.createDynamicGroup({
        ...a,
        ...(restored && { founder: false, restored }),
        // Durable browser storage, as the page keeps for a reload.
        ...(a.durable && {
          storage: async (identity, certificate) =>
            (window.vault ??= await api.GroupReload.create(
              identity,
              certificate,
            )),
        }),
        ...(a.fakeEnvelopes && {
          envelopes: api.fakeGroupEnvelopeModule(
            window.envelopeStats,
            window.envelopeControl,
          ),
        }),
        useStun: a.autoFixture ? "auto" : false,
        // A confirmed lookup URL lets a retry ask for help. The fixture's
        // RTCPeerConnection replaces every ICE server, so none is contacted.
        ...(a.autoFixture && {
          confirmLookup: async () => ["stun:lookup.invalid:3478"],
        }),
        onState: (s) => {
          window.current = s;
        },
        onMessage: async (m) => {
          // A test can hold this tab's display to act as a slow recipient.
          await window.holdDisplay;
          window.chat.push({ ...m, at: Date.now() });
        },
        onFile: async (from, progress) => {
          if (!progress?.file) return;
          const bytes = await progress.file.arrayBuffer();
          window.files.push({
            from,
            name: progress.filename,
            size: bytes.byteLength,
            sha512: Array.from(
              new Uint8Array(await crypto.subtle.digest("SHA-512", bytes)),
              (b) => b.toString(16).padStart(2, "0"),
            ).join(""),
          });
        },
        onError: (m) => window.errors.push(m),
      });
      if (
        a.signingSuite &&
        (api.identityAlgorithm(window.room.contact.identity) !==
          a.signingSuite ||
          window.room.contact.identity === window.namedKey)
      )
        throw Error(
          "Expected an unlinkable group key using the chosen algorithm.",
        );
      return window.room.contact;
    },
    args = {
      groupId,
      name,
      founder,
      allowDirect,
      blockExtraIce,
      autoFixture,
      failScout,
      signingSuite,
      fakeEnvelopes,
      durable,
    };
  const card = await p.evaluate(init, args);
  return { p, card, context, init, args };
}
/** Reload a durable member's tab as a person would: the page saves its
 * handoff on the way out and restores the same seat from it. */
async function reloadPeer(peer) {
  await peer.p.evaluate(() => {
    if (
      !window.vault.handoff({
        state: window.room.checkpoint(),
        discovery: "exchange",
        recovery: false,
        lookup: false,
        inviterOnly: false,
        namedRoom: false,
      })
    )
      throw Error("The reload handoff was not saved.");
    window.room.close();
    window.vault.close(true);
  });
  await peer.p.reload();
  const card = await peer.p.evaluate(peer.init, {
    ...peer.args,
    restore: true,
  });
  assert.equal(card.identity, peer.card.identity);
}
/** A guest whose join was cut comes back as its tab does after a reload:
 * the same identity, knowing nothing of the room. */
async function returnAsSelf(peer) {
  await peer.p.evaluate(async () => {
    const { ROLLING_VERSION } = await import("/group.js");
    if (
      !window.vault.handoff({
        joining: {
          version: ROLLING_VERSION,
          link: "https://p2party.com/#fixture",
          until: Date.now() + 60_000,
        },
        discovery: "exchange",
        recovery: false,
        lookup: false,
        inviterOnly: false,
      })
    )
      throw Error("The seat handoff was not saved.");
    window.room.close();
    window.vault.close(true);
  });
  await peer.p.reload();
  const card = await peer.p.evaluate(peer.init, {
    ...peer.args,
    restore: true,
  });
  assert.deepEqual(card, peer.card);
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
/** A pause rests on an observed disconnect: the coordinator signed its own
 * and sent it with the proposal, and the voters received it from it. */
async function observedPause(coordinator, voters, departed) {
  const sent = await coordinator.p.evaluate(() => window.observations.sent);
  assert.ok(sent.includes(departed), "The coordinator signed no observation.");
  let received = 0;
  for (const v of voters) {
    const seen = await v.p.evaluate(() => window.observations.seen);
    if (
      seen.some(
        (o) =>
          o.departed === departed &&
          o.observer === coordinator.card.identity &&
          o.from === coordinator.card.identity,
      )
    )
      received++;
  }
  return received;
}
/** Pause on disconnect: wait until every peer's certified roster holds
 * exactly these seats as paused (kept, not retired). */
async function pausedOn(peers, ids, timeout = 45000) {
  const expected = [...ids].sort();
  const deadline = performance.now() + timeout;
  for (;;) {
    const seen = await Promise.all(
      peers.map((p) => p.p.evaluate(() => window.pausedSeats())),
    );
    if (
      seen.every(
        (list) => JSON.stringify([...list].sort()) === JSON.stringify(expected),
      )
    )
      return;
    if (performance.now() > deadline)
      assert.fail(
        "Paused seats " +
          JSON.stringify(seen) +
          " are not " +
          JSON.stringify(expected),
      );
    await new Promise((r) => setTimeout(r, 250));
  }
}
// An involuntary disconnect keeps the absent member's seat: `paused` counts
// the certified seats of members that left without a Leave vote.
async function ready(members, timeout = 16000, paused = 0) {
  try {
    await Promise.all(
      members.map((m) =>
        m.p.waitForFunction(
          ({ count, seats }) =>
            window.current?.phase === "ready" &&
            window.current.members.length === seats &&
            window.current.reachable.length === count - 1 &&
            window.current.connected.length >= Math.min(3, count - 1) &&
            (count < 2 || window.current.standbyReady),
          { count: members.length, seats: members.length + paused },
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
  const sent = await Promise.allSettled(
    members.map((m, i) => call(m, "send", tag + i)),
  );
  if (sent.some((result) => result.status === "rejected")) {
    const counts = await Promise.all(
      members.map((m) =>
        m.p.evaluate(
          (tag) => ({
            epoch: window.current.epoch,
            connected: window.current.connected.length,
            displayed: window.chat.filter((c) => c.text.startsWith(tag)).length,
          }),
          tag,
        ),
      ),
    );
    throw Error(
      "Incomplete receipt set: " +
        JSON.stringify({
          failed: sent.flatMap((r, i) => (r.status === "rejected" ? [i] : [])),
          counts,
        }),
    );
  }
  for (const [i, m] of members.entries()) {
    const msgs = await m.p.evaluate(
      (tag) =>
        window.chat
          .filter((m) => m.text.startsWith(tag))
          .map(({ from, text }) => ({ from, text })),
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
  assert.ok(counts.every((n) => n > 0 && n < groups.length));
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
/** C reaches the group only through the coordinator H. A's records to C
 * cross H sealed; H forwards one capsule per target and never plaintext. */
async function sealedEnvelopes() {
  const id = crypto.randomUUID().replaceAll("-", ""),
    h = await newPeer(id, "Coordinator", true, true),
    a = await newPeer(id, "Author", false, true),
    c = await newPeer(id, "Behind the coordinator", false, false);
  const peers = [h, a, c];
  const reachable = (members) =>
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
  const shown = (who, text, timeout = 15000) =>
    who.p.waitForFunction(
      (text) => window.chat.some((m) => m.text === text),
      text,
      { timeout },
    );
  try {
    await invite(h, a);
    await reachable([h, a]);
    await invite(h, c);
    await reachable([h, a, c]);
    assert.equal(await c.p.evaluate(() => window.current.relayed.length), 1);
    assert.equal(await a.p.evaluate(() => window.current.relayed.length), 1);
    const everyone = "envelope/for every member",
      blind = "envelope/sealed for C alone";
    const quick = Array.from({ length: 20 }, (_, i) => "quick/" + i);
    for (const peer of peers)
      await peer.p.evaluate(
        (marks) => window.marks.push(...marks),
        [everyone, blind, ...quick],
      );
    await call(a, "send", everyone);
    await Promise.all([shown(h, everyone), shown(c, everyone)]);
    // A seals its next text for H while C's prekeys are withheld, then seals
    // a separate envelope for C alone once they return. H forwards that one.
    const [cDigest, hDigest] = await a.p.evaluate(
      (ids) => Promise.all(ids.map((id) => window.digestOf(id))),
      [c.card.identity, h.card.identity],
    );
    await a.p.evaluate(
      (name) => window.envelopeControl.hidden.add(name),
      cDigest,
    );
    await a.p.evaluate((text) => {
      window.blindSend = window.room.send(text, () => {});
    }, blind);
    await shown(h, blind);
    assert.equal(
      await c.p.evaluate(
        (text) => window.chat.some((m) => m.text === text),
        blind,
      ),
      false,
    );
    await a.p.evaluate(() => window.envelopeControl.hidden.clear());
    await shown(c, blind);
    await a.p.evaluate(() => window.blindSend);
    const logs = await Promise.all(
      peers.map((peer) => peer.p.evaluate(() => window.sealedLog)),
    );
    assert.ok(logs.flat().length > 0);
    assert.ok(
      logs.flat().every((record) => !record.plaintext),
      "A sealed record carried plaintext",
    );
    const [hLog] = logs;
    // Every record H forwards for another author holds exactly one capsule.
    const forwarded = hLog.filter(
      (r) => r.direction === "out" && r.author !== h.card.identity,
    );
    assert.ok(forwarded.length > 0);
    assert.ok(forwarded.every((r) => r.capsules.length === 1 && !r.targets));
    // H relayed at least one envelope that holds no capsule for H.
    const blindRelays = hLog.filter(
      (r) =>
        r.direction === "in" &&
        r.author === a.card.identity &&
        !r.capsules.includes(hDigest),
    );
    assert.ok(blindRelays.length > 0, "H received no envelope sealed past it");
    for (const relay of blindRelays) {
      assert.deepEqual(relay.targets, [c.card.identity]);
      assert.deepEqual(relay.capsules, [cDigest]);
      assert.ok(
        forwarded.some(
          (r) =>
            r.envelope === relay.envelope &&
            r.peer === c.card.identity &&
            r.capsules[0] === cDigest,
        ),
      );
    }
    assert.equal(
      await h.p.evaluate(
        (text) => window.chat.filter((m) => m.text === text).length,
        blind,
      ),
      1,
    );
    const requestsBefore = await a.p.evaluate(
      () => window.stockRequests.length,
    );
    const started = performance.now();
    // As the composer does: each send returns once the text is queued.
    await a.p.evaluate(async (texts) => {
      for (const text of texts) await window.room.send(text, () => {});
    }, quick);
    await a.p.waitForFunction(
      () => window.current.pendingTexts.length === 0,
      null,
      { timeout: 20000 },
    );
    const twentyMs = elapsed(started);
    for (const peer of [h, c])
      assert.deepEqual(
        (
          await peer.p.evaluate(() =>
            window.chat
              .map((m) => m.text)
              .filter((t) => t.startsWith("quick/")),
          )
        ).sort(),
        [...quick].sort(),
      );
    const requests = (await a.p.evaluate(() => window.stockRequests)).slice(
      requestsBefore,
    );
    // A asks early, at its low-water mark; it never runs out.
    assert.ok(
      requests.every((held) => held > 0),
      "A starved for prekeys during quick sends",
    );
    const stats = await Promise.all(
      peers.map((peer) => peer.p.evaluate(() => window.envelopeStats)),
    );
    const sealedRecords = (
      await Promise.all(
        peers.map((peer) => peer.p.evaluate(() => window.sealedLog)),
      )
    ).flat();
    assert.ok(sealedRecords.every((record) => !record.plaintext));
    return {
      sealedRecordsChecked: sealedRecords.length,
      relayedThroughCoordinator: forwarded.length,
      blindRelays: blindRelays.length,
      plaintextRecords: 0,
      twentyQuickSendsMs: twentyMs,
      starvedRequestsDuringQuickSends: requests.filter((held) => !held).length,
      earlyRequestsDuringQuickSends: requests.length,
      opened: stats.map((s) => s.opened),
      unknownKeys: stats.map((s) => s.unknown),
    };
  } finally {
    for (const peer of peers) await peer.context.close();
  }
}
/** Real SDK envelopes. C reaches the group only through the coordinator H.
 * Texts and files go both ways; times are Send to display on another page. */
/** Texts in flight to a member that reloads its tab reach it once each, in
 * the order they were sent: the sender seals them again for the restored
 * tab, and texts shown before the reload are not shown again. */
async function recipientReload() {
  const id = crypto.randomUUID().replaceAll("-", ""),
    h = await newPeer(id, "Coordinator", true, true),
    a = await newPeer(id, "Sender", false, true),
    c = await newPeer(
      id,
      "Reloads",
      false,
      true,
      false,
      false,
      false,
      undefined,
      true,
    );
  const peers = [h, a, c];
  const texts = (who, tag) =>
    who.p.evaluate(
      (tag) =>
        window.chat.filter((m) => m.text.startsWith(tag)).map((m) => m.text),
      tag,
    );
  const sendAll = (list) =>
    a.p.evaluate(async (list) => {
      for (const text of list) await window.room.send(text, () => {});
    }, list);
  const showsAll = (who, list, timeout = 60000) =>
    who.p.waitForFunction(
      (list) => list.every((t) => window.chat.some((m) => m.text === t)),
      list,
      { timeout },
    );
  try {
    await invite(h, a);
    await ready([h, a]);
    await invite(h, c);
    for (const peer of peers)
      await peer.p.waitForFunction(
        () =>
          window.current.canSend &&
          window.current.members.length === 3 &&
          window.current.connected.length === 2,
        null,
        { timeout: 20000 },
      );
    await a.p.waitForTimeout(3000);
    const before = ["before/0", "before/1", "before/2"];
    await sendAll(before);
    await showsAll(c, before);
    // C holds its display, so these arrive and wait unacknowledged.
    await c.p.evaluate(() => {
      window.holdDisplay = new Promise(() => {});
    });
    const held = Array.from({ length: 6 }, (_, i) => "held/" + i);
    const author = a.card.identity;
    const arrivedBefore = await c.p.evaluate(
      (author) =>
        window.sealedLog.filter(
          (r) => r.direction === "in" && r.author === author,
        ).length,
      author,
    );
    await sendAll(held);
    await showsAll(h, held);
    await c.p.waitForFunction(
      ({ author, count }) =>
        window.sealedLog.filter(
          (r) => r.direction === "in" && r.author === author,
        ).length >= count,
      { author, count: arrivedBefore + held.length },
      { timeout: 20000 },
    );
    assert.deepEqual(await texts(c, "held/"), []);
    const reloadAt = Date.now();
    await reloadPeer(c);
    // The coordinator lets the restored tab back into its kept seat, as an
    // introduction does after a reload.
    await pausedOn([h, a], [c.card.identity]);
    const back = await call(h, "createInvite");
    const reply = await call(c, "answerInvite", back, h.card, undefined, true);
    await call(h, "acceptAnswer", reply, c.card);
    await showsAll(c, held);
    // Its join proof over the current head and the coordinator's fresh
    // grant restored the seat and its vote; nobody approved anything.
    await pausedOn(peers, []);
    const heldAfterReloadMs = Date.now() - reloadAt;
    const after = ["after/0", "after/1", "after/2"];
    await sendAll(after);
    for (const peer of [h, c]) await showsAll(peer, after);
    // Exactly once and in send order. The texts shown before the reload
    // are not shown again.
    assert.deepEqual(await texts(c, "held/"), held);
    assert.deepEqual(await texts(c, "after/"), after);
    assert.deepEqual(await texts(c, "before/"), []);
    assert.deepEqual(await texts(h, ""), [...before, ...held, ...after]);
    return {
      inFlightDuringReload: held.length,
      heldAfterReloadMs,
      epochAfterReturn: await c.p.evaluate(() => window.current.epoch),
    };
  } finally {
    for (const peer of peers) await peer.context.close();
  }
}
/** A tab reloads into this release with an unsent text its previous release
 * saved without `after`, and with a saved text that no longer verifies. The
 * group opens, the old text is signed again with its id and shown once, and
 * the broken one is dropped with a warning. */
async function oldOutbox() {
  const id = crypto.randomUUID().replaceAll("-", ""),
    h = await newPeer(id, "Coordinator", true, true),
    a = await newPeer(
      id,
      "Sender reloads",
      false,
      true,
      false,
      false,
      false,
      undefined,
      true,
    ),
    c = await newPeer(id, "Misses the text", false, true);
  const peers = [h, a, c];
  const texts = (who, tag) =>
    who.p.evaluate(
      (tag) =>
        window.chat.filter((m) => m.text.startsWith(tag)).map((m) => m.text),
      tag,
    );
  try {
    await invite(h, a);
    await ready([h, a]);
    await invite(h, c);
    for (const peer of peers)
      await peer.p.waitForFunction(
        () =>
          window.current.canSend &&
          window.current.members.length === 3 &&
          window.current.connected.length === 2,
        null,
        { timeout: 20000 },
      );
    await a.p.waitForTimeout(3000);
    // C misses the text, so it stays in A's saved outbox.
    await c.p.evaluate(() => (window.dropTexts = true));
    await a.p.evaluate(() => window.room.send("old/queued", () => {}));
    await h.p.waitForFunction(() =>
      window.chat.some((m) => m.text === "old/queued"),
    );
    // Save it as the previous release did, without `after`, next to a
    // record whose text no longer matches its id.
    const saved = await a.p.evaluate(async () => {
      const [record] = await window.vault.list("text-outbox");
      delete record.signed.after;
      await window.vault.put(["text-outbox", record.signed.id], record);
      const broken = structuredClone(record);
      broken.signed.id = "f".repeat(128);
      broken.signed.text = "changed";
      await window.vault.put(["text-outbox", broken.signed.id], broken);
      return { id: record.signed.id, count: 2 };
    });
    const warnings = [];
    a.p.on("console", (m) => {
      if (m.type() === "warning") warnings.push(m.text());
    });
    await reloadPeer(a);
    await pausedOn([h, c], [a.card.identity]);
    const back = await call(h, "createInvite");
    const reply = await call(a, "answerInvite", back, h.card, undefined, true);
    await call(h, "acceptAnswer", reply, a.card);
    await c.p.evaluate(() => (window.dropTexts = false));
    await c.p.waitForFunction(
      () => window.chat.some((m) => m.text === "old/queued"),
      null,
      { timeout: 30000 },
    );
    await a.p.waitForFunction(
      () => window.current.pendingTexts.length === 0,
      null,
      { timeout: 30000 },
    );
    for (const peer of [h, c]) {
      assert.deepEqual(await texts(peer, "old/"), ["old/queued"]);
      assert.equal(
        await peer.p.evaluate(
          () => window.chat.find((m) => m.text === "old/queued").id,
        ),
        saved.id,
      );
    }
    assert.equal(
      warnings.filter((w) => w.includes("no longer verifies")).length,
      1,
    );
    return {
      savedRecords: saved.count,
      groupOpened: true,
      keptId: true,
      shownOnce: true,
      droppedWithWarning: 1,
    };
  } finally {
    for (const peer of peers) await peer.context.close();
  }
}
async function coordinatorPath(direct = false) {
  const id = crypto.randomUUID().replaceAll("-", ""),
    h = await newPeer(id, "Coordinator", true, true),
    a = await newPeer(id, "Direct", false, true),
    c = await newPeer(
      id,
      direct ? "Also direct" : "Behind the coordinator",
      false,
      direct,
    );
  const peers = [h, a, c];
  const shown = (who, text, timeout = 30000) =>
    who.p.waitForFunction(
      (text) => window.chat.some((m) => m.text === text),
      text,
      { timeout },
    );
  const arrival = (who, text) =>
    who.p.evaluate(
      (text) => window.chat.find((m) => m.text === text)?.at,
      text,
    );
  async function sendFile(from, name, size) {
    return from.p.evaluate(
      async ({ name, size }) => {
        const bytes = new Uint8Array(size);
        for (let i = 0; i < size; i += 65536)
          crypto.getRandomValues(bytes.subarray(i, Math.min(size, i + 65536)));
        const digest = Array.from(
          new Uint8Array(await crypto.subtle.digest("SHA-512", bytes)),
          (b) => b.toString(16).padStart(2, "0"),
        ).join("");
        const started = Date.now();
        await window.room.sendFile(
          new File([bytes], name),
          new AbortController().signal,
          () => {},
        );
        return { digest, started, confirmed: Date.now() };
      },
      { name, size },
    );
  }
  async function received(who, from, name, digest) {
    await who.p.waitForFunction(
      ({ from, name }) =>
        window.files.some((f) => f.from === from && f.name === name),
      { from: from.card.identity, name },
      { timeout: 60000 },
    );
    const file = await who.p.evaluate(
      ({ from, name }) =>
        window.files.find((f) => f.from === from && f.name === name),
      { from: from.card.identity, name },
    );
    assert.equal(file.sha512, digest);
    return file.size;
  }
  try {
    await invite(h, a);
    await ready([h, a]);
    await invite(h, c);
    for (const peer of peers)
      await peer.p.waitForFunction(
        () =>
          window.current.canSend &&
          window.current.members.length === 3 &&
          window.current.reachable.length === 2,
        null,
        { timeout: 20000 },
      );
    if (direct)
      for (const peer of peers)
        await peer.p.waitForFunction(
          () => window.current.connected.length === 2,
          null,
          { timeout: 20000 },
        );
    else
      assert.equal(await c.p.evaluate(() => window.current.relayed.length), 1);
    // Let each member hold the others' first prekeys, as after joining.
    await a.p.waitForTimeout(3000);
    const timings = {};
    for (const [from, to, text] of [
      [a, c, "path/A to C"],
      [c, a, "path/C to A"],
    ]) {
      const sent = Date.now();
      await call(from, "send", text);
      await shown(to, text);
      timings[text] = (await arrival(to, text)) - sent;
    }
    const burst = Array.from({ length: 10 }, (_, i) => "burst/" + i);
    const burstStart = Date.now();
    await a.p.evaluate(async (texts) => {
      for (const text of texts) await window.room.send(text, () => {});
    }, burst);
    for (const text of burst) for (const to of [h, c]) await shown(to, text);
    const burstArrivals = await Promise.all(
      burst.map((text) => arrival(c, text)),
    );
    const order = (who, tag) =>
      who.p.evaluate(
        (tag) =>
          window.chat.filter((m) => m.text.startsWith(tag)).map((m) => m.text),
        tag,
      );
    for (const to of [h, c]) assert.deepEqual(await order(to, "burst/"), burst);
    // A recipient that stops showing texts fills only its own window: the
    // others still get every text at once, and it gets all of them, in
    // order, once it catches up.
    const held = Array.from({ length: 12 }, (_, i) => "held/" + i);
    await c.p.evaluate(() => {
      window.holdDisplay = new Promise((r) => (window.releaseDisplay = r));
    });
    const heldStart = Date.now();
    await a.p.evaluate(async (texts) => {
      for (const text of texts) await window.room.send(text, () => {});
    }, held);
    for (const text of held) await shown(h, text, 15000);
    const othersWhileHeldMs = Date.now() - heldStart;
    assert.deepEqual(await order(c, "held/"), []);
    await c.p.evaluate(() => {
      window.holdDisplay = undefined;
      window.releaseDisplay();
    });
    for (const text of held) await shown(c, text, 30000);
    const heldCatchUpMs = Date.now() - heldStart;
    for (const to of [h, c]) assert.deepEqual(await order(to, "held/"), held);
    const files = {};
    for (const [from, to, name, size] of [
      [a, c, "from-direct.bin", 1_500_000],
      [c, a, "from-behind.bin", 700_000],
    ]) {
      const sent = await sendFile(from, name, size);
      files[name] = {
        bytes: await received(to, from, name, sent.digest),
        coordinatorBytes: await received(h, from, name, sent.digest),
        confirmedMs: sent.confirmed - sent.started,
      };
    }
    const hostRelayed = await h.p.evaluate(
      (author) =>
        window.sealedLog.filter(
          (r) => r.direction === "out" && r.author === author,
        ).length,
      c.card.identity,
    );
    if (!direct) assert.ok(hostRelayed > 0);
    return {
      singleTextMs: timings,
      burstOfTenMs: Math.max(...burstArrivals) - burstStart,
      burstFirstMs: Math.min(...burstArrivals) - burstStart,
      othersWhileHeldMs,
      heldCatchUpMs,
      files,
      relayedByCoordinator: hostRelayed,
    };
  } finally {
    for (const peer of peers) await peer.context.close();
  }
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
              if (frame.kind === "history-page") {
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
/**
 * A join that breaks between the room adding a guest and the guest learning
 * it. The link is cut at each such point, in a room of two and of three:
 *   add    the room has added the guest; the guest never hears of it
 *   proof  the guest heard, and its proof never reaches the host
 *   seat   the room has seated the guest; the guest never hears of it
 * The guest then returns as the same identity and must be given its own
 * seat, with the room open to others meanwhile.
 */
async function untakenSeat() {
  const results = [];
  const everyone = [];
  /** `on`'s link to `target` closes instead of carrying one frame. */
  const cut = (on, target, kind, proposal) =>
    on.p.evaluate(
      async ({ target, kind, proposal }) => {
        const { DynamicGroupLink } = await import("/group.js");
        const send = DynamicGroupLink.prototype.send;
        window.cuts = 0;
        DynamicGroupLink.prototype.send = function (frame) {
          if (
            !window.cuts &&
            this.peer?.identity === target &&
            frame.kind === kind &&
            (frame.cert ?? frame).proposal.type === proposal
          ) {
            window.cuts++;
            this.close("The test cut this link.");
            return Promise.resolve();
          }
          return send.call(this, frame);
        };
      },
      { target, kind, proposal },
    );
  const seats = (peer) =>
    peer.p.evaluate(async () => {
      const { verifyRollingChain } = await import("/group.js");
      const view = await verifyRollingChain(window.room.checkpoint().chain);
      return {
        members: view.members.map((m) => m.identity),
        arriving: (view.arriving ?? []).map((m) => m.identity),
        canInvite: window.current.canInvite,
        adds: window.room
          .checkpoint()
          .chain.certificates.filter((c) => c.proposal.type === "add")
          .map((c) => c.proposal.grant.member.identity),
      };
    });
  const room = async (size) => {
    const id = crypto.randomUUID().replaceAll("-", "");
    const members = [await newPeer(id, "Host", true)];
    for (let i = 1; i < size - 1; i++) {
      members.push(await newPeer(id, "Member " + i));
      await invite(members[0], members[i]);
      await ready(members);
    }
    everyone.push(...members);
    return { id, members, host: members[0] };
  };
  const guestOf = async (id, name = "Guest") => {
    const guest = await newPeer(
      id,
      name,
      false,
      true,
      false,
      false,
      false,
      undefined,
      true,
    );
    everyone.push(guest);
    return guest;
  };
  /** The join that breaks. Resolves once the host has dealt with the break. */
  const brokenJoin = async (host, guest, point) => {
    if (point === "proof") await cut(guest, host.card.identity, "seat", "seat");
    else await cut(host, guest.card.identity, "commit", point);
    const offer = await call(host, "createInvite");
    const reply = await call(guest, "answerInvite", offer, host.card);
    await call(host, "acceptAnswer", reply, guest.card).catch(() => {});
    assert.equal(
      await (point === "proof" ? guest : host).p.evaluate(() => window.cuts),
      1,
      "The link was cut at " + point,
    );
    // The host is free again: to invite anyone, or, with the guest seated
    // and gone, to wait for that member as for any other.
    await host.p.waitForFunction(
      (seated) =>
        seated
          ? window.current.phase === "unavailable" || window.current.canInvite
          : window.current.canInvite,
      point === "seat",
    );
  };
  /** The guest's invitation back: by name when the room waits for it. */
  const inviteBack = async (host, guest) => {
    const waited = (await seats(host)).members.includes(guest.card.identity);
    const offer = await call(
      host,
      "createInvite",
      ...(waited ? [guest.card.identity] : []),
    );
    const reply = await call(guest, "answerInvite", offer, host.card);
    await call(host, "acceptAnswer", reply, guest.card);
  };
  try {
    for (const size of [2, 3])
      for (const point of ["add", "proof", "seat"]) {
        const { id, members, host } = await room(size);
        const guest = await guestOf(id);
        await brokenJoin(host, guest, point);
        const broken = await seats(host);
        if (point === "seat") {
          // The guest proved it learned of its admission, so the seat is its
          // own: a member like any other whose link dropped.
          assert.deepEqual(broken.arriving, []);
          assert.ok(broken.members.includes(guest.card.identity));
        } else {
          // Added and never seated: not a member, and in nobody's way.
          assert.deepEqual(broken.arriving, [guest.card.identity]);
          assert.equal(broken.members.length, size - 1);
          assert.equal(broken.canInvite, true);
        }
        // The same identity returns and is given the seat it already has.
        await returnAsSelf(guest);
        await inviteBack(host, guest);
        await ready([...members, guest]);
        for (const peer of [...members, guest]) {
          const now = await seats(peer);
          assert.equal(now.members.length, size);
          assert.deepEqual(now.arriving, []);
          assert.deepEqual(
            now.adds.filter((added) => added === guest.card.identity),
            [guest.card.identity],
            "One admission, one seat",
          );
        }
        await chat([...members, guest], `seat-${size}-${point}/`);
        results.push({ size, point, recovered: true });
      }

    // A seat nobody took does not keep a third person out of a room of two.
    {
      const { id, host } = await room(2);
      const absent = await guestOf(id, "Never arrived");
      await brokenJoin(host, absent, "add");
      const third = await guestOf(id, "Third");
      await invite(host, third);
      await ready([host, third]);
      assert.deepEqual((await seats(host)).arriving, [absent.card.identity]);
      // Its owner can still take it, later, as a third member.
      await returnAsSelf(absent);
      await inviteBack(host, absent);
      await ready([host, third, absent]);
      results.push({ thirdAdmittedPastUntakenSeat: true });

      // Someone who left and comes back is a new member: a new identity, a
      // second admission, and the old seat stays retired.
      await call(third, "leave");
      await ready([host, absent]);
      const back = await guestOf(id, "Third");
      assert.notEqual(back.card.identity, third.card.identity);
      await invite(host, back);
      await ready([host, absent, back]);
      const after = await seats(host);
      assert.ok(after.members.includes(back.card.identity));
      assert.ok(!after.members.includes(third.card.identity));
      assert.ok(after.adds.includes(third.card.identity));
      assert.ok(after.adds.includes(back.card.identity));
      results.push({ returnedWithNewIdentityIsNewMember: true });
    }
    return results;
  } finally {
    for (const peer of everyone) await peer.context.close();
  }
}
async function longHistory() {
  const id = crypto.randomUUID().replaceAll("-", ""),
    host = await newPeer(id, "Founder", true),
    a = await newPeer(id, "Resident");
  let guest;
  try {
    await invite(host, a);
    await ready([host, a]);
    for (let i = 0; i < 17; i++) {
      guest = await newPeer(id, "Visitor " + i);
      await invite(host, guest);
      await ready([host, a, guest]);
      await call(guest, "leave");
      await ready([host, a]);
      await guest.context.close();
      guest = undefined;
    }
    const before = await host.p.evaluate(async () => {
      const { DynamicGroupLink } = await import("/group.js"),
        original = DynamicGroupLink.prototype.send;
      window.historyStats = { bytes: 0, certificates: 0 };
      DynamicGroupLink.prototype.send = function (f) {
        if (f.kind === "history-page") {
          window.historyStats.bytes += new TextEncoder().encode(
            JSON.stringify(f),
          ).length;
          if (f.last) window.historyStats.certificates++;
        }
        return original.call(this, f);
      };
      return window.current.epoch;
    });
    guest = await newPeer(id, "History replay");
    await invite(host, guest);
    await ready([host, a, guest]);
    const history = await host.p.evaluate(() => window.historyStats);
    assert.ok(
      before > 32 &&
        history.certificates >= before &&
        history.bytes > 48 * 1024,
    );
    const t = performance.now();
    await a.p.evaluate(() =>
      window.room.send(String.fromCharCode(0).repeat(256 * 1024)),
    );
    for (const recipient of [host, guest])
      assert.ok(
        await recipient.p.evaluate(() =>
          window.chat.some(
            (m) =>
              m.text.length === 256 * 1024 &&
              m.text === String.fromCharCode(0).repeat(256 * 1024),
          ),
        ),
      );
    return {
      replayedEpochs: before,
      historyPageBytes: history.bytes,
      largeTextBytes: 256 * 1024,
      verifiedRecipients: 2,
      largeTextMs: elapsed(t),
    };
  } finally {
    for (const peer of [guest, a, host].filter(Boolean))
      await peer.context.close();
  }
}
async function dualLoss() {
  const id = crypto.randomUUID().replaceAll("-", ""),
    host = await newPeer(id, "Founder", true),
    members = [host];
  try {
    for (let i = 1; i < 6; i++) {
      const next = await newPeer(id, "Member " + i);
      await invite(host, next);
      members.push(next);
      await ready(members);
    }
    const initialLinks = await links(members);
    const survivors = members.slice(2),
      t = performance.now();
    await Promise.all([host.context.close(), members[1].context.close()]);
    // Both absent members keep their seats.
    await ready(survivors, 43000, 2);
    const recoveryMs = elapsed(t);
    const successor = survivors[0];
    assert.equal(
      await successor.p.evaluate(() => window.current.coordinator),
      successor.card.identity,
    );
    const fresh = await newPeer(id, "After both outages");
    members.push(fresh);
    await invite(successor, fresh);
    survivors.push(fresh);
    await ready(survivors, 16000, 2);
    return {
      initialMembers: 6,
      initialLinks,
      abruptlyLost: 2,
      recoveryMs,
      afterNewAdmission: survivors.length,
      verifiedDeliveries: await chat(survivors, "dual-outage/"),
    };
  } finally {
    for (const member of members) await member.context.close();
  }
}
async function pairLeave() {
  const id = crypto.randomUUID().replaceAll("-", ""),
    h = await newPeer(id, "Founder", true),
    a = await newPeer(id, "Successor"),
    third = await newPeer(id, "Invited after transfer");
  try {
    await invite(h, a);
    await ready([h, a]);
    const t = performance.now();
    await call(h, "leave");
    await a.p.waitForFunction(
      () => window.current.canInvite && window.current.members.length === 1,
      null,
      { timeout: 10000 },
    );
    const handoffMs = elapsed(t);
    await invite(a, third);
    await ready([a, third]);
    const delivered = await chat([a, third], "graceful-pair/");
    await call(third, "leave");
    await a.p.waitForFunction(
      () => window.current.canInvite && window.current.members.length === 1,
      null,
      { timeout: 10000 },
    );
    return { handoffMs, delivered, remainingCoordinatorCanInvite: true };
  } finally {
    for (const member of [h, a, third]) await member.context.close();
  }
}
async function partition() {
  const id = crypto.randomUUID().replaceAll("-", ""),
    h = await newPeer(id, "Only bridge", true, false),
    a = await newPeer(id, "Only host A", false, false),
    b = await newPeer(id, "Only host B", false, false);
  try {
    await invite(h, a);
    await ready([h, a]);
    await invite(h, b);
    for (const peer of [h, a, b])
      await peer.p.waitForFunction(
        () =>
          window.current.canSend &&
          window.current.members.length === 3 &&
          window.current.reachable.length === 2,
      );
    const delivered = await chat([h, a, b], "before-cut/");
    await h.context.close();
    for (const peer of [a, b]) {
      await peer.p.waitForFunction(
        () => !window.current.canSend && window.current.connected.length === 0,
        null,
        { timeout: 35000 },
      );
      await assert.rejects(call(peer, "createInvite"));
      await assert.rejects(call(peer, "send", "Across the cut"));
    }
    return {
      deliveredBeforeCut: delivered,
      remaining: 2,
      canCertifyOrConfirm: false,
    };
  } finally {
    for (const peer of [h, a, b]) await peer.context.close();
  }
}
async function automaticHelp() {
  const id = crypto.randomUUID().replaceAll("-", ""),
    h = await newPeer(id, "Host", true, true, false, true),
    a = await newPeer(id, "First", false, true, false, true, "failed"),
    b = await newPeer(id, "Second", false, true, false, true, "empty");
  try {
    await invite(h, a);
    await ready([h, a]);
    const invitation = await call(h, "createInvite"),
      answer = await call(b, "answerInvite", invitation, h.card);
    for (const peer of [a, b])
      await peer.p.evaluate(() => {
        window.extraIce.armed = true;
      });
    await call(h, "acceptAnswer", answer, b.card);
    await ready([h, a, b]);
    const counters = await Promise.all(
      [a, b].map((peer) => peer.p.evaluate(() => window.extraIce)),
    );
    assert.ok(counters.some((c) => c.local > 0));
    assert.ok(counters.every((c) => c.assisted > 0));
    const answerTransactions = await Promise.all(
      [a, b].map((peer) =>
        peer.p.evaluate(() => {
          if (
            window.manualOffers.length !== 1 ||
            window.manualOffers[0].sctp?.state !== "connected"
          )
            throw Error(
              "The manually supplied offer did not retain its connected answer transaction.",
            );
          const scout = window.pcs[1];
          if (scout.remoteDescription || scout.connectionState !== "closed")
            throw Error("Local discovery held a remote offer or stayed open.");
          return window.manualOffers.length;
        }),
      ),
    );
    return {
      answerTransactions,
      failedAndEmptyScoutsRecovered: true,
      localAttempts: counters.reduce((sum, c) => sum + c.local, 0),
      authorizedHelpAttempts: counters.reduce((sum, c) => sum + c.assisted, 0),
      externalStunPackets: 0,
      verifiedDeliveries: await chat([h, a, b], "after-auto/"),
    };
  } finally {
    for (const peer of [h, a, b]) await peer.context.close();
  }
}
async function sparseLoss(keepOnePath = false) {
  const id = crypto.randomUUID().replaceAll("-", ""),
    h = await newPeer(id, "Founder", true),
    members = [h];
  try {
    for (let i = 1; i < 12; i++) {
      const next = await newPeer(id, "Member " + i);
      await invite(h, next);
      members.push(next);
      await ready(members);
    }
    const leaf = members.at(-1),
      others = members.slice(0, -1);
    const before = await leaf.p.evaluate(() => ({
      head: window.current.epoch,
      links: window.current.connected.length,
    }));
    assert.equal(before.links, 3);
    const started = performance.now();
    if (keepOnePath) {
      // Drop the actual leaf links to H and the first prepared standby. The
      // second standby retains its authenticated link and can return a live signature.
      for (const peer of [h, members[1]]) {
        for (const [a, b] of [
          [leaf, peer],
          [peer, leaf],
        ])
          await a.p.evaluate((id) => {
            window.blocked.add(id);
            window.groupEdges.get(id)?.close("Controlled network partition");
          }, b.card.identity);
      }
      await leaf.p.waitForFunction(() => window.probes.alive.size >= 1, null, {
        timeout: 16000,
      });
      await leaf.p.waitForTimeout(3800);
      for (const m of others)
        assert.equal(
          await m.p.evaluate(() => window.current.epoch),
          before.head,
        );
      return {
        certifiedMembers: 12,
        blockedPhysicalPaths: 2,
        remainingLeafLinks: await leaf.p.evaluate(
          () => window.current.connected.length,
        ),
        signedLiveReplies: await leaf.p.evaluate(
          () => window.probes.alive.size,
        ),
        removalPrevented: true,
      };
    }
    const linked = await leaf.p.evaluate(() => window.current.connected);
    await leaf.context.close();
    // Pause on disconnect: the lost leaf keeps its seat, paused, and the
    // others continue without it. The pause rests on an observed
    // disconnect: fewer members than a majority had a link to the leaf, so
    // the others voted on the coordinator's signed observation. No probe is
    // required.
    await ready(others, 45000, 1);
    const removalMs = elapsed(started);
    await pausedOn(others, [leaf.card.identity]);
    assert.ok(linked.length < 7);
    const observationReceivers = await observedPause(
      h,
      others.slice(1),
      leaf.card.identity,
    );
    assert.equal(observationReceivers, others.length - 1);
    for (const m of others) {
      assert.equal(
        await m.p.evaluate(() => window.current.coordinator),
        h.card.identity,
      );
    }
    const observations = await Promise.all(
      others.map((p) =>
        p.p.evaluate(() => ({
          requests: window.probes.nonces.size,
          negativeResponses: window.probes.loss.size,
        })),
      ),
    );
    const votersWithIndependentChallenges = observations.filter(
        (o) => o.requests > 0,
      ).length,
      witnesses = observations.filter((o) => o.negativeResponses > 0).length;
    const survivorDeliveries = await chat(others, "sparse-survivors/");
    const fresh = await newPeer(id, "Guest after leaf recovery");
    members.push(fresh);
    await invite(h, fresh);
    await ready([...others, fresh], 16000, 1);
    return {
      initialMembers: 12,
      lostLeafPhysicalNeighbors: before.links,
      pausedSeatKept: true,
      leafLinks: linked.length,
      observationReceivers,
      votersWithIndependentChallenges,
      witnesses,
      removalMs,
      survivorDeliveries,
      replacementAdmitted: true,
    };
  } finally {
    for (const peer of members) await peer.context.close();
  }
}
async function partialFounderLoss() {
  const id = crypto.randomUUID().replaceAll("-", ""),
    h = await newPeer(id, "Founder", true),
    a = await newPeer(id, "First ranked"),
    b = await newPeer(id, "Second ranked"),
    c = await newPeer(id, "Surviving bridge");
  let fresh;
  const members = [h, a, b, c],
    survivors = [a, b, c];
  // `paused` counts the seats kept by members lost without a Leave vote; a
  // lost member must also have left every survivor's reachable set.
  const reachable = (peers, timeout, paused = 0) =>
    Promise.all(
      peers.map((p) =>
        p.p.waitForFunction(
          ({ seats, live }) =>
            window.current.canSend &&
            window.current.members.length === seats &&
            window.current.reachable.length === live - 1,
          { seats: peers.length + paused, live: peers.length },
          { timeout },
        ),
      ),
    );
  try {
    // The two ranked guests never had a direct authenticated edge. This also
    // exercises the later departure's independent, previously connected witness.
    for (const [first, second] of [
      [a, b],
      [b, a],
    ])
      await first.p.evaluate(
        (id) => window.blocked.add(id),
        second.card.identity,
      );
    for (let i = 1; i < members.length; i++) {
      await invite(h, members[i]);
      await reachable(members.slice(0, i + 1), 12000);
    }
    const expected = [3, 2, 2, 3];
    await Promise.all(
      members.map((p, i) =>
        p.p.waitForFunction(
          (count) => window.current.connected.length === count,
          expected[i],
          { timeout: 19000 },
        ),
      ),
    );
    const before = await Promise.all(
      members.map((p) => p.p.evaluate(() => window.current.connected.length)),
    );
    assert.deepEqual(before, [3, 2, 2, 3]);
    await chat(members, "before-path/");
    const t = performance.now();
    await h.context.close();
    try {
      await reachable(survivors, 37000, 1);
    } catch (error) {
      console.error(
        "survivor graph",
        await Promise.all(
          survivors.map((p) =>
            p.p.evaluate(() => ({
              epoch: window.current.epoch,
              phase: window.current.phase,
              direct: window.current.connected.length,
              roster: window.current.members.length,
              ready: window.current.standbyReady,
              coordinatorIsSelf:
                window.current.coordinator === window.room.contact.identity,
            })),
          ),
        ),
      );
      throw error;
    }
    const recoveryMs = elapsed(t);
    // A successor coordinates; the founder's seat is kept, paused.
    assert.ok(await c.p.evaluate(() => window.current.canInvite));
    await pausedOn(survivors, [h.card.identity]);
    const after = await chat(survivors, "after-path/");
    const afterPhysical = await Promise.all(
      survivors.map((p) => p.p.evaluate(() => window.current.connected.length)),
    );
    fresh = await newPeer(id, "Invited across the path");
    await invite(c, fresh);
    await reachable([...survivors, fresh], 20000, 1);
    const withGuest = await chat([...survivors, fresh], "path-newcomer/");
    for (const peer of [a, b])
      await peer.p.waitForFunction(
        () => window.current.connected.length === 2,
        null,
        { timeout: 16000 },
      );
    const peripheralAt = performance.now();
    await a.context.close();
    const remaining = [b, c, fresh];
    try {
      await reachable(remaining, 38000, 2);
    } catch (e) {
      console.error(
        "peripheral",
        await Promise.all(
          remaining.map((p) =>
            p.p.evaluate(() => ({
              epoch: window.current.epoch,
              direct: window.current.connected.length,
              roster: window.current.members.length,
              requests: window.probes.nonces.size,
              witnessed: window.probes.loss.size,
            })),
          ),
        ),
      );
      throw e;
    }
    // The lost ordinary member is paused too, with no probe evidence
    // required; any probes are only a chance for it to answer.
    await pausedOn(remaining, [h.card.identity, a.card.identity]);
    // The founder's seat was paused by an election; the ordinary member's
    // by the new coordinator's signed observation of its own lost link.
    const coordinator = remaining.find(
      (p) => p.card.identity === c.card.identity,
    );
    assert.equal(
      await observedPause(
        coordinator,
        remaining.filter((p) => p !== coordinator),
        a.card.identity,
      ),
      remaining.length - 1,
    );
    const independentlyProbed = await b.p.evaluate(
      () => window.probes.nonces.size > 0,
    );
    const ordinaryWitness = await fresh.p.evaluate(
      () => window.probes.loss.size > 0,
    );
    return {
      before,
      afterPhysical,
      recoveryMs,
      confirmedAfterElection: after,
      confirmedAfterAdmission: withGuest,
      peripheralMs: elapsed(peripheralAt),
      independentlyProbed,
      ordinaryWitness,
      confirmedAfterPeripheral: await chat(remaining, "final-path/"),
    };
  } finally {
    for (const peer of [...members, fresh].filter(Boolean))
      await peer.context.close();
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
  // A successor takes over; the founder keeps its seat while it is away.
  await ready(surviving, 35000, 1);
  const handoffMs = elapsed(t),
    ids = await Promise.all(
      surviving.map((p) => p.p.evaluate(() => window.current.coordinator)),
    );
  assert.equal(new Set(ids).size, 1);
  const next = surviving.find((m) => m.card.identity === ids[0]);
  assert.ok(next);
  assert.equal(next.card.identity, surviving[0].card.identity);
  const late = await newPeer(id, "Joined after handoff"),
    when = performance.now();
  await invite(next, late);
  surviving.push(late);
  await ready(surviving, 16000, 1);
  const lateJoinMs = elapsed(when);
  postChat = await chat(surviving, "after/");
  const after = await links(surviving);
  const departed = surviving.find((m) => m !== next);
  const removalAt = performance.now();
  await departed.context.close();
  const remaining = surviving.filter((m) => m !== departed);
  await ready(remaining, 35000, 2);
  assert.equal(
    await next.p.evaluate(() => window.current.coordinator),
    next.card.identity,
  );
  const removalMs = elapsed(removalAt),
    followingDisplays = await chat(remaining, "post-removal/");
  const extra = await newPeer(id, "Joined after ordinary departure");
  await invite(next, extra);
  remaining.push(extra);
  await ready(remaining, 16000, 2);
  const postRemovalInviteDisplays = await chat(remaining, "rolling/");
  await call(next, "createInvite");
  const gracefulAt = performance.now();
  await call(extra, "leave");
  // A Leave vote retires the seat for good.
  const stayed = remaining.filter((m) => m !== extra);
  await ready(stayed, 10000, 2);
  assert.equal(await next.p.evaluate(() => window.current.canInvite), true);
  const gracefulGuestMs = elapsed(gracefulAt),
    afterGraceful = await chat(stayed, "graceful/");
  const coordinatorAt = performance.now();
  await call(next, "leave");
  const rest = stayed.filter((m) => m !== next);
  if (rest.length >= 2) {
    await ready(rest, 10000, 2);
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
  // The prepared standby certifies itself; the founder keeps its seat.
  await b.p.waitForFunction(
    () => window.current?.canInvite && window.current.members.length === 2,
    null,
    { timeout: 35000 },
  );
  const replacement = await newPeer(secondId, "After prepared pair");
  await invite(b, replacement);
  await ready([b, replacement], 16000, 1);
  await replacement.context.close();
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
    preparedTwoPersonCrashRecovered: true,
    hosted: hostedResult,
    webSockets: 0,
    externalHttp: 0,
    stunOrTurn: 0,
  };
}
async function mixedSigningGroup() {
  const groupId = crypto.randomUUID().replaceAll("-", "");
  const suites = ["ML-DSA-65", "Ed25519", "SLH-DSA-SHA2-192s"];
  const peers = await Promise.all(
    suites.map((suite, index) =>
      newPeer(groupId, suite, index === 0, true, false, false, false, suite),
    ),
  );
  try {
    for (const guest of peers.slice(1)) await invite(peers[0], guest);
    await ready(peers, 45000);
    await chat(peers, "mixed-suite message ");
    return { accountRecoveryAndGroupSignatures: suites, members: peers.length };
  } finally {
    await Promise.all(peers.map((peer) => peer.context.close()));
  }
}
let deadline;
try {
  const scenarios = process.argv.includes("--old-outbox")
    ? oldOutbox()
    : process.argv.includes("--reload")
      ? recipientReload()
      : process.argv.includes("--direct-path")
        ? coordinatorPath(true)
        : process.argv.includes("--coordinator-path")
          ? coordinatorPath()
          : process.argv.includes("--envelopes")
            ? sealedEnvelopes()
            : process.argv.includes("--identity")
              ? mixedSigningGroup()
              : process.argv.includes("--partial-host")
                ? partialFounderLoss()
                : process.argv.includes("--sparse-leaf")
                  ? sparseLoss()
                  : process.argv.includes("--live-leaf")
                    ? sparseLoss(true)
                    : process.argv.includes("--auto-help")
                      ? automaticHelp()
                      : process.argv.includes("--partition")
                        ? partition()
                        : process.argv.includes("--history-only")
                          ? longHistory()
                          : process.argv.includes("--dual-loss")
                            ? dualLoss()
                            : process.argv.includes("--pair-leave")
                              ? pairLeave()
                              : process.argv.includes("--seats")
                                ? untakenSeat()
                                : process.argv.includes("--catch-up-only")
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
  await Promise.all([browser.close(), firefoxHost?.close()]);
  await server.stop(true);
}
