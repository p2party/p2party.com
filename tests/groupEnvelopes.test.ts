import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import {
  decodeGroupFrame,
  encodeGroupFrame,
  type DynamicFrame,
} from "../src/lib/dynamicGroupWire";
import {
  forwardedFrame,
  GroupEnvelopeSession,
  readSealed,
  sealedFrame,
  type SealedEnvelope,
} from "../src/lib/groupEnvelopeSession";
import {
  fakeGroupEnvelopeModule,
  newFakeStats,
  type FakeEnvelopeStats,
} from "./support/fakeGroupEnvelopes";
import { group, type Device } from "./support/rollingGroup";

const encoder = new TextEncoder();
const decoder = new TextDecoder();
type Delivery = { text: string; envelope: string };
type Node = {
  name: string;
  id: string;
  device: Device;
  session: GroupEnvelopeSession;
  stats: FakeEnvelopeStats;
  forgotten: string[];
  delivered: Delivery[];
  unknown: string[];
  reseals: { from: string; envelope: string }[];
  sent: { to: string; frame: DynamicFrame; wire: Uint8Array }[];
};

/** A, B and C; B coordinates. C is reachable from A only through B unless
 * `direct` adds the A–C link. Every record crosses the real wire encoding. */
async function network(direct = false) {
  const { devices, view } = await group(3);
  const [A, B, C] = devices.map((d) => d.card.identity);
  const links = new Set([`${A}|${B}`, `${B}|${C}`]);
  if (direct) links.add(`${A}|${C}`);
  const linked = (x: string, y: string) =>
    links.has(`${x}|${y}`) || links.has(`${y}|${x}`);
  const queue: { source: string; to: string; wire: Uint8Array }[] = [];
  const drop = { adverts: new Set<string>() };
  const nodes = new Map<string, Node>();
  const send = (source: string, to: string, frame: DynamicFrame) => {
    const wire = encodeGroupFrame(frame);
    nodes.get(source)!.sent.push({ to, frame, wire });
    if (frame.kind === "group-advert" && drop.adverts.has(`${source}>${to}`))
      return;
    queue.push({ source, to, wire });
  };
  const route = (self: string, to: string) =>
    linked(self, to)
      ? to
      : self !== B && linked(self, B) && linked(B, to)
        ? B
        : undefined;
  const make = async (device: Device, name: string) => {
    const id = device.card.identity;
    const stats = newFakeStats();
    const node: Node = {
      name,
      id,
      device,
      stats,
      forgotten: [],
      delivered: [],
      unknown: [],
      reseals: [],
      sent: [],
      session: await GroupEnvelopeSession.create(
        fakeGroupEnvelopeModule(stats),
        {
          self: id,
          anchor: view.anchor,
          signer: device.signer,
          async send(to, frame) {
            const hop = route(id, to);
            if (!hop) throw Error("unreachable");
            send(id, hop, frame);
          },
          target: (peer) =>
            linked(id, peer) ? 7 : route(id, peer) ? 2 : undefined,
          member: (peer) => [A, B, C].includes(peer),
          forget: (peer) => node.forgotten.push(peer),
          stocked: () => {},
        },
      ),
    };
    nodes.set(id, node);
    return node;
  };
  const a = await make(devices[0], "A"),
    b = await make(devices[1], "B"),
    c = await make(devices[2], "C");
  async function handle(node: Node, source: string, f: DynamicFrame) {
    if (f.kind === "group-text") {
      const parts = readSealed(f, 3);
      if (node.id === B && source === f.author && Array.isArray(f.targets))
        for (const to of f.targets as string[]) {
          const frame = forwardedFrame(
            f,
            parts,
            (await node.session.digest(to)).hex,
          );
          if (frame) send(B, to, frame);
        }
      const mine = parts.capsules.get(node.session.self.hex);
      if (!mine) return;
      const plain = await node.session.open(
        f.author as string,
        f.envelope as string,
        mine,
        f.index as number,
        parts.body,
      );
      if (plain === "unknown") {
        node.unknown.push(f.envelope as string);
        await node.session.askReseal(f.author as string, f.envelope as string);
        return;
      }
      node.delivered.push({
        text: decoder.decode(plain),
        envelope: f.envelope as string,
      });
      return;
    }
    if (f.to !== node.id) {
      // The coordinator relays a member's own control record unchanged.
      if (node.id === B && source === f.from && linked(B, f.to as string))
        send(B, f.to as string, f);
      return;
    }
    if (source !== f.from && source !== B) return;
    if (f.kind === "group-reseal") {
      const request = await node.session.readReseal(f);
      if (request) node.reseals.push(request);
      return;
    }
    await node.session.receive(f);
  }
  /** Deliver until nothing is in flight, including refills sent on open. */
  async function pump() {
    for (let idle = 0; idle < 3;) {
      const next = queue.shift();
      if (!next) {
        idle++;
        await new Promise((r) => setTimeout(r, 1));
        continue;
      }
      idle = 0;
      await handle(
        nodes.get(next.to)!,
        next.source,
        decodeGroupFrame(Uint8Array.from(next.wire)),
      );
    }
  }
  async function stockAll() {
    for (const node of [a, b, c])
      for (const peer of [A, B, C])
        if (peer !== node.id) await node.session.refresh(peer);
    await pump();
  }
  /** Seal once for `to` and dispatch like the transport: direct recipients
   * get their own capsule; members behind B travel in one record to B. */
  async function sendText(from: Node, to: string[], text: string) {
    const { key, starved } = await from.session.seal(to);
    if (!key) return { starved };
    const sealed: SealedEnvelope = {
      envelope: key.envelope,
      body: (await key.key.seal(
        0,
        encoder.encode(text),
      )) as Uint8Array<ArrayBuffer>,
      capsules: key.capsules,
    };
    key.key.wipe();
    await dispatch(from, sealed, [...key.recipients]);
    return { starved, sealed };
  }
  async function dispatch(from: Node, sealed: SealedEnvelope, to: string[]) {
    const header = {
      kind: "group-text" as const,
      head: view.head,
      epoch: view.epoch,
      author: from.id,
      envelope: sealed.envelope,
      index: 0,
    };
    const digest = (id: string) => from.session.digest(id);
    const relayed = to.filter((id) => !linked(from.id, id));
    for (const id of to.filter((id) => linked(from.id, id))) {
      const frame = await sealedFrame(
        digest,
        header,
        sealed,
        [id, ...(id === B ? relayed : [])],
        id === B ? relayed : undefined,
      );
      if (frame) send(from.id, id, frame);
    }
    if (relayed.length && !to.includes(B)) {
      const frame = await sealedFrame(digest, header, sealed, relayed, relayed);
      if (frame) send(from.id, B, frame);
    }
  }
  return {
    a,
    b,
    c,
    ids: { A, B, C },
    nodes,
    drop,
    pump,
    stockAll,
    sendText,
    dispatch,
    make,
  };
}
const contains = (haystack: Uint8Array, needle: Uint8Array) => {
  outer: for (let i = 0; i + needle.length <= haystack.length; i++) {
    for (let j = 0; j < needle.length; j++)
      if (haystack[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
};

afterEach(() => setSystemTime());

describe("per-recipient group envelopes", () => {
  test("adverts are signed by the certified identity and keep the 7 and 2 targets", async () => {
    const net = await network();
    await net.stockAll();
    const { a, b, c, ids } = net;
    expect(await a.session.available(ids.B)).toBe(7);
    expect(await b.session.available(ids.A)).toBe(7);
    // A and C reach each other only through the coordinator.
    expect(await a.session.available(ids.C)).toBe(2);
    expect(await c.session.available(ids.A)).toBe(2);
    expect(a.stats.verifyCalls).toBe(a.stats.accepted);
    // The coordinator relayed both of those adverts and holds none of them.
    const relayed = b.sent.filter((s) => s.frame.kind === "group-advert");
    expect(
      relayed.some((s) => s.frame.from === ids.C && s.frame.to === ids.A),
    ).toBe(true);
    expect(await b.session.available(ids.C)).toBe(7);
  });

  test("a coordinator that is not a recipient forwards no plaintext and cannot open the envelope", async () => {
    const net = await network();
    await net.stockAll();
    const { a, b, c, ids } = net;
    const secret = "only for C: the gate code is 4417";
    const { sealed } = await net.sendText(a, [ids.C], secret);
    await net.pump();
    expect(c.delivered).toEqual([{ text: secret, envelope: sealed!.envelope }]);
    expect(b.delivered).toEqual([]);
    const plain = encoder.encode(secret);
    const carried = [
      ...a.sent.filter((s) => s.to === ids.B),
      ...b.sent.filter((s) => s.to === ids.C),
    ].filter((s) => s.frame.kind === "group-text");
    expect(carried.length).toBe(2);
    for (const { wire } of carried) expect(contains(wire, plain)).toBe(false);
    // The forwarded record carries the body and exactly C's capsule.
    const forwarded = b.sent.find((s) => s.frame.kind === "group-text")!;
    const parts = readSealed(decodeGroupFrame(forwarded.wire), 3);
    expect([...parts.capsules.keys()]).toEqual([
      (await c.session.digest(ids.C)).hex,
    ]);
    // B holds no capsule of its own and cannot open C's.
    const capsule = [...parts.capsules.values()][0];
    const attempt = await b.session
      .open(ids.A, sealed!.envelope, capsule, 0, parts.body)
      .catch(() => "refused");
    expect(attempt === "unknown" || attempt === "refused").toBe(true);
  });

  test("a coordinator that is a recipient opens only its own capsule and forwards exactly one per target", async () => {
    const net = await network();
    await net.stockAll();
    const { a, b, c, ids } = net;
    await net.sendText(a, [ids.B, ids.C], "to everyone");
    await net.pump();
    expect(b.delivered.map((d) => d.text)).toEqual(["to everyone"]);
    expect(c.delivered.map((d) => d.text)).toEqual(["to everyone"]);
    const toB = a.sent.find((s) => s.frame.kind === "group-text")!;
    const incoming = decodeGroupFrame(toB.wire);
    expect(incoming.targets).toEqual([ids.C]);
    expect(readSealed(incoming, 3).capsules.size).toBe(2);
    const forwarded = b.sent.filter((s) => s.frame.kind === "group-text");
    expect(forwarded.length).toBe(1);
    const out = decodeGroupFrame(forwarded[0].wire);
    expect(out.targets).toBeUndefined();
    expect(readSealed(out, 3).capsules.size).toBe(1);
    expect(contains(forwarded[0].wire, encoder.encode("to everyone"))).toBe(
      false,
    );
  });

  test("twenty quick sends each wait at most for one refill", async () => {
    const net = await network();
    await net.stockAll();
    const { a, b, ids } = net;
    let waits = 0;
    for (let i = 0; i < 20; i++) {
      let sent = await net.sendText(a, [ids.B], "quick " + i);
      if (sent.starved.length) {
        waits++;
        // One round of deliveries brings the refill B sends while opening.
        await net.pump();
        sent = await net.sendText(a, [ids.B], "quick " + i);
      }
      expect(sent.starved).toEqual([]);
      if (i % 3 === 2) await net.pump();
    }
    await net.pump();
    expect(b.delivered.map((d) => d.text)).toEqual(
      Array.from({ length: 20 }, (_, i) => "quick " + i),
    );
    expect(waits).toBeLessThanOrEqual(3);
    // Every prekey opened once; B never needed to answer a stock request.
    expect(b.stats.opened).toBe(20);
    expect(
      a.sent.filter((s) => s.frame.kind === "group-advert-request").length,
    ).toBe(0);
  });

  test("a recipient reload leads to an authenticated re-seal and one delivery", async () => {
    const net = await network();
    await net.stockAll();
    const { a, ids } = net;
    // A seals for C, but C reloads before the envelope arrives.
    const first = await net.sendText(a, [ids.C], "across a reload");
    const lost = net.nodes.get(ids.C)!;
    lost.session.destroy();
    const reloaded = await net.make(lost.device, "C again");
    await net.pump();
    expect(reloaded.unknown).toEqual([first.sealed!.envelope]);
    expect(reloaded.delivered).toEqual([]);
    // The request reached A through B, signed by C's certified identity.
    expect(a.reseals).toEqual([
      { from: ids.C, envelope: first.sealed!.envelope },
    ]);
    // C's new instance advertises; A forgets what it sealed for C's old one.
    await reloaded.session.refresh(ids.A);
    await reloaded.session.refresh(ids.B);
    await net.pump();
    expect(a.forgotten).toContain(ids.C);
    expect(await a.session.available(ids.C)).toBe(2);
    const again = await net.sendText(a, [ids.C], "across a reload");
    await net.pump();
    expect(reloaded.delivered).toEqual([
      { text: "across a reload", envelope: again.sealed!.envelope },
    ]);
    // Resending the old envelope cannot deliver a second copy.
    await net.dispatch(a, first.sealed!, [ids.C]);
    await net.pump();
    expect(reloaded.delivered.length).toBe(1);
    // A replayed re-seal request names an envelope A already replaced.
    expect(
      await a.session
        .readReseal({
          kind: "group-reseal",
          from: ids.C,
          to: ids.A,
          envelope: first.sealed!.envelope,
          signature: "00".repeat(64),
        })
        .catch(() => "rejected"),
    ).toBe("rejected");
  });

  test("a relay cannot alter, redirect or replay an advertisement", async () => {
    const net = await network();
    await net.stockAll();
    const { a, b, c, ids } = net;
    const advert = c.sent.find(
      (s) => s.frame.kind === "group-advert" && s.frame.to === ids.A,
    )!;
    const before = await a.session.available(ids.C);
    // Tampered body, forwarded by B.
    const tampered = decodeGroupFrame(Uint8Array.from(advert.wire));
    tampered.bytes![300] ^= 1;
    await a.session.receive(tampered);
    // The same batch presented as addressed to B.
    await b.session.receive({ ...decodeGroupFrame(advert.wire), to: ids.B });
    // A replay of the batch A already holds.
    await a.session.receive(decodeGroupFrame(advert.wire));
    expect(await a.session.available(ids.C)).toBe(before);
    expect(await b.session.available(ids.C)).toBe(7);
    expect(a.stats.accepted).toBeGreaterThan(0);
  });

  test("a lost refill leads to a stock request and a reset of that pair only", async () => {
    const net = await network(true);
    await net.stockAll();
    const { a, b, ids } = net;
    let now = Date.now();
    setSystemTime(now);
    net.drop.adverts.add(`${ids.B}>${ids.A}`);
    for (let i = 0; i < 7; i++) await net.sendText(a, [ids.B], "drain " + i);
    await net.pump();
    expect(await a.session.available(ids.B)).toBe(0);
    // A starves; after the refill window it asks B. B tops the pool up to
    // its target, and that batch is lost as well.
    expect((await net.sendText(a, [ids.B], "blocked")).starved).toEqual([
      ids.B,
    ]);
    setSystemTime((now += 3000));
    await net.sendText(a, [ids.B], "blocked");
    await net.pump();
    expect(await a.session.available(ids.B)).toBe(0);
    expect(b.forgotten).toEqual([]);
    net.drop.adverts.clear();
    // B now counts a full pool at A while A holds none. B resets the pair
    // only once nothing from A opened for a while.
    setSystemTime((now += 4100));
    await net.sendText(a, [ids.B], "blocked");
    await net.pump();
    expect(b.forgotten).toEqual([]);
    setSystemTime(now + 4100);
    await net.sendText(a, [ids.B], "blocked");
    await net.pump();
    expect(b.forgotten).toContain(ids.A);
    expect(a.forgotten).toContain(ids.B);
    expect(await a.session.available(ids.B)).toBe(7);
    expect(await b.session.available(ids.A)).toBe(7);
    const sent = await net.sendText(a, [ids.B], "after reset");
    await net.sendText(b, [ids.A], "and back");
    await net.pump();
    expect(b.delivered.at(-1)).toEqual({
      text: "after reset",
      envelope: sent.sealed!.envelope,
    });
    expect(a.delivered.at(-1)?.text).toBe("and back");
    // C's pools were not touched.
    expect(await a.session.available(ids.C)).toBe(7);
  });
});

describe("the test envelope implementation", () => {
  test("prekeys are single use and a content key is bound to its index and ID", async () => {
    const net = await network(true);
    await net.stockAll();
    const { a, b, ids } = net;
    const { sealed } = await net.sendText(a, [ids.B], "once");
    await net.pump();
    expect(b.delivered.map((d) => d.text)).toEqual(["once"]);
    const toB = a.sent.find((s) => s.frame.kind === "group-text")!;
    const parts = readSealed(decodeGroupFrame(toB.wire), 3);
    const capsule = parts.capsules.get(b.session.self.hex)!;
    // A retry of the same envelope opens from the cache.
    expect(
      decoder.decode(
        (await b.session.open(
          ids.A,
          sealed!.envelope,
          capsule,
          0,
          parts.body,
        )) as Uint8Array,
      ),
    ).toBe("once");
    // Another index or a forged ID does not open the body.
    await expect(
      b.session.open(ids.A, sealed!.envelope, capsule, 1, parts.body),
    ).rejects.toThrow();
    const forged = "ab".repeat(64);
    expect(await b.session.open(ids.A, forged, capsule, 0, parts.body)).toBe(
      "unknown",
    );
    expect(b.stats.opened).toBe(1);
  });
});
