import type { DynamicFrame } from "./dynamicGroupWire";
import type {
  GroupContentKey,
  GroupEnvelopeModule,
  GroupEnvelopes,
} from "./groupEnvelopeApi";
import { groupPolicyDigest } from "./groupMessagePolicy";
import {
  isGroupIdentity,
  isSignature,
  rollingBytes,
  verifyRollingSignature,
  type RollingSigner,
} from "./rollingGroupKeys";
import { isRollingDigest } from "./rollingGroupProtocol";
import { hex, unhex } from "./volunteerChannels";

/**
 * Per-recipient envelopes for one peer-hosted group.
 *
 * Every member keeps, for every other member, a small pool of that member's
 * single-use prekeys. A sender wraps a fresh content key once per recipient,
 * so a coordinator that forwards a message carries capsules it cannot open.
 * This class owns the pools, the advertisements that refill them and the
 * re-seal requests that follow a reload. The group transport owns routing,
 * the outbox and delivery receipts.
 */

export const ENVELOPE_CONTROL_KINDS: ReadonlySet<string> = new Set([
  "group-advert",
  "group-advert-request",
  "group-reseal",
]);
/** A direct link keeps seven prekeys in stock, a coordinator path two. */
export type EnvelopeTarget = 2 | 7;
export type MemberDigest = { hex: string; bytes: Uint8Array<ArrayBuffer> };
/** A content key wrapped for a fixed set of recipients. */
export type EnvelopeKey = {
  /** Lowercase hex of the 64-byte message ID bound into every capsule. */
  envelope: string;
  key: GroupContentKey;
  /** Capsule per recipient member digest (lowercase hex). */
  capsules: ReadonlyMap<string, Uint8Array>;
  /** Recipient identities. */
  recipients: ReadonlySet<string>;
};
export type EnvelopeHost = {
  self: string;
  anchor: string;
  signer: RollingSigner;
  /** Route a control record to a member, directly or through the coordinator. */
  send(to: string, frame: DynamicFrame): Promise<void>;
  /** 7 over a direct link, 2 through the coordinator, undefined when unreachable. */
  target(peer: string): EnvelopeTarget | undefined;
  /** A current or paused member of the certified roster. */
  member(id: string): boolean;
  /** The member reloaded or reset its pools: drop anything sealed to it. */
  forget(peer: string): void;
  /** New prekeys of this member arrived: queued work may continue. */
  stocked(peer: string): void;
};

// A sender asks for prekeys only after a refill had time to arrive.
const STARVED_MS = 2500;
const REQUEST_MS = 4000;
// A member resets a pair only when the pools disagree and nothing from that
// member opened recently. In-flight envelopes keep opening until then.
const RESET_QUIET_MS = 8000;
const RESET_MS = 10_000;
const RESEAL_MS = 10_000;
const RESEAL_PER_AUTHOR = 4;
const RELEASE_MS = 120_000;
const OPENED = 1024;
const instancePattern = /^[0-9a-f]{28}$/u;
class Retry extends Error {}

/** SHA-512 digest identifying a member inside one group. */
export async function memberDigest(
  anchor: string,
  identity: string,
): Promise<MemberDigest> {
  const bytes = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-512",
      rollingBytes("envelope-member", [anchor, identity]),
    ),
  );
  return { hex: hex(bytes), bytes };
}
/** Sortable per-page instance: milliseconds, then 64 random bits. A reload
 * gets a later instance, and a replayed older one cannot roll a pair back. */
function newInstance() {
  return (
    Date.now().toString(16).padStart(12, "0") +
    hex(crypto.getRandomValues(new Uint8Array(8)))
  );
}
const resealBytes = (
  anchor: string,
  from: string,
  to: string,
  envelope: string,
) => rollingBytes("envelope-reseal", [anchor, from, to, envelope]);

type Peer = {
  instance?: string;
  outstanding: number;
  target?: EnvelopeTarget;
  starvedSince?: number;
  lastRequest: number;
  lastReset: number;
  lastOpen: number;
  // Accepting this member's prekeys and advertising this tab's own run in
  // separate lanes: a slow signature never holds up incoming stock. A reset
  // takes both lanes, so it never overlaps either one.
  inbound: Promise<unknown>;
  outbound: Promise<unknown>;
};
type Lane = "in" | "out" | "both";

export class GroupEnvelopeSession {
  readonly instance = newInstance();
  private readonly peers = new Map<string, Peer>();
  private readonly digests = new Map<string, Promise<MemberDigest>>();
  private readonly identities = new Map<string, string>();
  private readonly opened = new Set<string>();
  private readonly releases = new Map<
    string,
    { timer: ReturnType<typeof setTimeout>; author: string }
  >();
  private readonly resealAsked = new Map<string, number>();
  private sealing: Promise<unknown> = Promise.resolve();
  private closed = false;

  static async create(module: GroupEnvelopeModule, host: EnvelopeHost) {
    const [policyDigest, self] = await Promise.all([
      groupPolicyDigest(),
      memberDigest(host.anchor, host.self),
    ]);
    const envelopes = await module.createGroupEnvelopes({
      groupAnchor: unhex(host.anchor),
      policyDigest,
      self: self.bytes,
      sign: async (message) => unhex(await host.signer.sign(message)),
    });
    return new GroupEnvelopeSession(module, host, envelopes, self);
  }
  private constructor(
    private readonly module: GroupEnvelopeModule,
    private readonly host: EnvelopeHost,
    private readonly envelopes: GroupEnvelopes,
    readonly self: MemberDigest,
  ) {
    this.digests.set(host.self, Promise.resolve(self));
    this.identities.set(self.hex, host.self);
  }

  /** The digest that names a member's capsule. */
  digest(identity: string): Promise<MemberDigest> {
    let found = this.digests.get(identity);
    if (!found) {
      found = memberDigest(this.host.anchor, identity).then((d) => {
        this.identities.set(d.hex, identity);
        return d;
      });
      this.digests.set(identity, found);
    }
    return found;
  }
  private peer(id: string): Peer {
    let p = this.peers.get(id);
    if (!p)
      this.peers.set(
        id,
        (p = {
          outstanding: 0,
          lastRequest: 0,
          lastReset: 0,
          lastOpen: 0,
          inbound: Promise.resolve(),
          outbound: Promise.resolve(),
        }),
      );
    return p;
  }
  /** One step at a time per member and lane, in arrival order. */
  private serial<T>(id: string, lane: Lane, task: () => Promise<T>) {
    const p = this.peer(id);
    const before =
      lane === "in"
        ? p.inbound
        : lane === "out"
          ? p.outbound
          : Promise.all([p.inbound, p.outbound]);
    const run = before.then(task, task);
    const settled = run.catch(() => {});
    if (lane !== "out") p.inbound = settled;
    if (lane !== "in") p.outbound = settled;
    return run;
  }
  private live() {
    if (this.closed) throw new Error("The group closed.");
  }

  async available(peer: string) {
    if (this.closed) return 0;
    return this.envelopes.available((await this.digest(peer)).bytes);
  }

  /** Bring a member's stock of this browser's prekeys back to its target when
   * it is at or below half. Returns once the advertisement left this tab. */
  refresh(peer: string): Promise<void> {
    if (this.closed || peer === this.host.self) return Promise.resolve();
    return this.serial(peer, "out", async () => {
      const target = this.host.target(peer);
      if (this.closed || !target || !this.host.member(peer)) return;
      const p = this.peer(peer);
      if (p.target === target && p.outstanding > Math.floor(target / 2)) return;
      await this.advertise(peer, p, target);
    }).catch(() => {});
  }
  private async advertise(
    peer: string,
    p: Peer,
    target: EnvelopeTarget,
    reset = false,
  ) {
    const d = await this.digest(peer);
    this.live();
    // Name the member's instance this batch was made for, as of its start.
    const addressed = p.instance ?? "";
    const advert = await this.envelopes.advertise(d.bytes, target);
    if (this.peers.get(peer) !== p) return;
    p.target = target;
    // A null batch means the SDK counts at least `target` unused prekeys there.
    p.outstanding = advert ? target : Math.max(p.outstanding, target);
    if (!advert) return;
    await this.host.send(peer, {
      kind: "group-advert",
      from: this.host.self,
      to: peer,
      instance: this.instance,
      peer: addressed,
      ...(reset && { reset: true }),
      bytes: advert as Uint8Array<ArrayBuffer>,
    });
  }
  private reset(peer: string, p: Peer, d: MemberDigest) {
    this.envelopes.dropPeer(d.bytes);
    p.outstanding = 0;
    p.target = undefined;
    p.starvedSince = undefined;
    for (const [name, release] of this.releases)
      if (release.author === peer) {
        clearTimeout(release.timer);
        this.releases.delete(name);
      }
    this.host.forget(peer);
  }

  /** Read an advertisement or a stock request addressed to this member. The
   * transport has already checked the hop: the author itself or the coordinator. */
  async receive(f: DynamicFrame): Promise<void> {
    const from = f.from;
    if (
      this.closed ||
      (f.kind !== "group-advert" && f.kind !== "group-advert-request") ||
      typeof from !== "string" ||
      from === this.host.self ||
      f.to !== this.host.self ||
      !this.host.member(from) ||
      typeof f.instance !== "string" ||
      !instancePattern.test(f.instance) ||
      typeof f.peer !== "string" ||
      (f.peer !== "" && !instancePattern.test(f.peer))
    )
      return;
    const instance = f.instance,
      addressed = f.peer;
    const known = this.peer(from).instance;
    // A stock request, a member's new instance and a pair reset change this
    // tab's own pool for the member too, so they hold both lanes.
    const lane: Lane =
      f.kind === "group-advert-request" ||
      (!!known && instance > known) ||
      (f.reset === true && addressed === this.instance)
        ? "both"
        : "in";
    let refill = false;
    await this.serial(from, lane, async () => {
      const p = this.peer(from);
      // A record from an instance the member already replaced is stale.
      if (p.instance && instance < p.instance) return;
      // A later instance reloaded and lost this browser's prekeys.
      let reset = !!p.instance && instance > p.instance;
      if (f.kind === "group-advert" && f.reset === true)
        reset ||= addressed === this.instance;
      // Another record changed the instance meanwhile: read this one again
      // holding both lanes.
      if (reset && lane !== "both") throw new Retry();
      const d = await this.digest(from);
      this.live();
      p.instance = instance;
      if (reset) {
        this.reset(from, p, d);
        refill = true;
      }
      if (f.kind === "group-advert-request") {
        await this.answer(from, p, d);
        return;
      }
      // A batch made for this browser's previous instance has no secrets here.
      if (
        (addressed !== "" && addressed !== this.instance) ||
        !(f.bytes instanceof Uint8Array)
      )
        return;
      try {
        await this.envelopes.acceptAdvert(
          d.bytes,
          f.bytes,
          async (message, signature) => {
            try {
              await verifyRollingSignature(
                from,
                Uint8Array.from(message),
                hex(signature),
              );
              return true;
            } catch {
              return false;
            }
          },
        );
      } catch {
        return;
      }
      p.starvedSince = undefined;
      this.host.stocked(from);
    }).catch((error) => {
      if (!(error instanceof Retry)) throw error;
      return this.receive(f);
    });
    if (refill) await this.refresh(from);
  }
  private async answer(from: string, p: Peer, d: MemberDigest) {
    const target = this.host.target(from);
    if (!target) return;
    const now = Date.now();
    const advert = await this.envelopes.advertise(d.bytes, target);
    if (advert) {
      p.target = target;
      p.outstanding = target;
      await this.host.send(from, {
        kind: "group-advert",
        from: this.host.self,
        to: from,
        instance: this.instance,
        peer: p.instance ?? "",
        bytes: advert as Uint8Array<ArrayBuffer>,
      });
      return;
    }
    // This browser counts enough stock there, yet the member has none: an
    // advertisement was lost or a sealed message never arrived. Start the
    // pair again from empty pools on both sides.
    if (now - p.lastReset < RESET_MS || now - p.lastOpen < RESET_QUIET_MS)
      return;
    p.lastReset = now;
    this.reset(from, p, d);
    await this.advertise(from, p, target, true);
  }
  private async request(peer: string) {
    const p = this.peer(peer),
      now = Date.now();
    p.starvedSince ??= now;
    if (now - p.starvedSince < STARVED_MS || now - p.lastRequest < REQUEST_MS)
      return;
    p.lastRequest = now;
    await this.host.send(peer, {
      kind: "group-advert-request",
      from: this.host.self,
      to: peer,
      instance: this.instance,
      peer: p.instance ?? "",
    });
  }

  /** Wrap one fresh content key for every recipient that has a prekey in
   * stock. The others are returned as starved; this browser asks them for
   * prekeys and the caller retries once they arrive. */
  seal(
    recipients: readonly string[],
    signal?: AbortSignal,
  ): Promise<{ key?: EnvelopeKey; starved: string[] }> {
    const run = this.sealing.then(async () => {
      this.live();
      const unique = [...new Set(recipients)].filter(
        (id) => id !== this.host.self,
      );
      const digests = await Promise.all(unique.map((id) => this.digest(id)));
      this.live();
      const ready: [string, MemberDigest][] = [],
        starved: string[] = [];
      for (const [i, id] of unique.entries()) {
        if (this.envelopes.available(digests[i].bytes) > 0)
          ready.push([id, digests[i]]);
        else starved.push(id);
      }
      for (const id of starved) void this.request(id).catch(() => {});
      if (!ready.length) return { starved };
      for (const [id] of ready) this.peer(id).starvedSince = undefined;
      const messageId = crypto.getRandomValues(new Uint8Array(64));
      const { key, capsules } = await this.envelopes.sealKey(
        messageId,
        ready.map(([, d]) => d.bytes),
        AbortSignal.any([
          ...(signal ? [signal] : []),
          AbortSignal.timeout(15_000),
        ]),
      );
      if (ready.some(([, d]) => !capsules.has(d.hex))) {
        key.wipe();
        throw new Error("The group envelope is missing a recipient capsule.");
      }
      return {
        key: {
          envelope: hex(messageId),
          key,
          capsules,
          recipients: new Set(ready.map(([id]) => id)),
        },
        starved,
      };
    });
    this.sealing = run.catch(() => {});
    return run;
  }

  /** Unwrap this member's capsule and open the body. "unknown" means the
   * capsule names a prekey this browser no longer holds; the caller asks the
   * author to re-seal. */
  async open(
    author: string,
    envelope: string,
    capsule: Uint8Array,
    index: number,
    body: Uint8Array,
  ): Promise<Uint8Array | "unknown"> {
    this.live();
    if (!isRollingDigest(envelope)) throw new Error("Invalid envelope ID.");
    const d = await this.digest(author),
      id = unhex(envelope);
    let key: GroupContentKey;
    try {
      key = await this.envelopes.openKey(d.bytes, id, capsule);
    } catch (error) {
      if (error instanceof this.module.GroupEnvelopeUnknownKey)
        return "unknown";
      throw error;
    }
    const name = author + "/" + envelope;
    if (!this.opened.has(name)) {
      this.opened.add(name);
      if (this.opened.size > OPENED)
        this.opened.delete(this.opened.values().next().value!);
      const p = this.peer(author);
      p.lastOpen = Date.now();
      p.outstanding = Math.max(0, p.outstanding - 1);
      if (p.outstanding <= Math.floor((p.target ?? 2) / 2))
        void this.refresh(author);
    }
    // Keep the key for retries of this envelope, then let the SDK forget it.
    clearTimeout(this.releases.get(name)?.timer);
    this.releases.set(name, {
      author,
      timer: setTimeout(() => {
        this.releases.delete(name);
        if (!this.closed) this.envelopes.release(d.bytes, id);
      }, RELEASE_MS),
    });
    return key.open(index, body);
  }

  /** Ask the author for a fresh envelope, signed so a relay cannot spend the
   * author's prekeys on this member's behalf. */
  async askReseal(author: string, envelope: string) {
    const name = author + "/" + envelope,
      now = Date.now();
    for (const [key, at] of this.resealAsked)
      if (now - at >= RESEAL_MS) this.resealAsked.delete(key);
    // One request per envelope, and a few per author, per window: a member
    // that sends unopenable envelopes cannot make this tab sign without end.
    const recent = [...this.resealAsked.keys()].filter((key) =>
      key.startsWith(author + "/"),
    ).length;
    if (this.resealAsked.has(name) || recent >= RESEAL_PER_AUTHOR) return;
    this.resealAsked.set(name, now);
    const signature = await this.host.signer.sign(
      resealBytes(this.host.anchor, this.host.self, author, envelope),
    );
    this.live();
    await this.host.send(author, {
      kind: "group-reseal",
      from: this.host.self,
      to: author,
      envelope,
      signature,
    });
  }
  /** Check a re-seal request addressed to this author. */
  async readReseal(f: DynamicFrame) {
    const { from, envelope, signature } = f;
    if (
      f.kind !== "group-reseal" ||
      f.to !== this.host.self ||
      !isGroupIdentity(from) ||
      from === this.host.self ||
      !this.host.member(from) ||
      !isRollingDigest(envelope) ||
      !isSignature(signature)
    )
      return;
    await verifyRollingSignature(
      from,
      resealBytes(this.host.anchor, from, this.host.self, envelope),
      signature,
    );
    return { from, envelope };
  }

  /** The member left or was removed: wipe everything about it. */
  async dropPeer(peer: string) {
    if (this.closed || peer === this.host.self) return;
    const d = await this.digest(peer);
    if (this.closed) return;
    this.envelopes.dropPeer(d.bytes);
    for (const [name, release] of this.releases)
      if (release.author === peer) {
        clearTimeout(release.timer);
        this.releases.delete(name);
      }
    this.peers.delete(peer);
  }
  destroy() {
    if (this.closed) return;
    this.closed = true;
    for (const { timer } of this.releases.values()) clearTimeout(timer);
    this.releases.clear();
    this.envelopes.destroy();
  }
}

/** Binary layout of a sealed text or file write: the body, then each capsule
 * in the order the header lists them. */
export type SealedParts = {
  body: Uint8Array<ArrayBuffer>;
  capsules: Map<string, Uint8Array<ArrayBuffer>>;
};
const MAX_CAPSULE = 64 * 1024;
export function packSealed(
  header: { kind: string; bytes?: never; [key: string]: unknown },
  body: Uint8Array,
  capsules: readonly (readonly [string, Uint8Array])[],
): DynamicFrame {
  const bytes = new Uint8Array(
    body.length + capsules.reduce((n, [, c]) => n + c.length, 0),
  );
  bytes.set(body);
  let offset = body.length;
  for (const [, capsule] of capsules) {
    bytes.set(capsule, offset);
    offset += capsule.length;
  }
  return {
    ...header,
    body: body.length,
    capsules: capsules.map(([name, c]) => [name, c.length]),
    bytes,
  };
}
export function readSealed(f: DynamicFrame, limit: number): SealedParts {
  const bytes = f.bytes,
    list = f.capsules;
  if (
    !(bytes instanceof Uint8Array) ||
    !Number.isSafeInteger(f.body) ||
    (f.body as number) < 0 ||
    !Array.isArray(list) ||
    list.length > limit
  )
    throw new Error("Invalid sealed group record.");
  let offset = f.body as number;
  const capsules = new Map<string, Uint8Array<ArrayBuffer>>();
  for (const entry of list as unknown[]) {
    if (
      !Array.isArray(entry) ||
      entry.length !== 2 ||
      !isRollingDigest(entry[0]) ||
      capsules.has(entry[0]) ||
      !Number.isSafeInteger(entry[1]) ||
      entry[1] < 1 ||
      entry[1] > MAX_CAPSULE ||
      offset + entry[1] > bytes.length
    )
      throw new Error("Invalid sealed group record.");
    capsules.set(entry[0], bytes.subarray(offset, offset + entry[1]));
    offset += entry[1];
  }
  if (offset !== bytes.length) throw new Error("Invalid sealed group record.");
  return { body: bytes.subarray(0, f.body as number), capsules };
}

export type SealedEnvelope = {
  envelope: string;
  body: Uint8Array<ArrayBuffer>;
  capsules: ReadonlyMap<string, Uint8Array>;
};
export type SealedHeader = {
  kind: "group-text" | "group-file";
  head: unknown;
  epoch: unknown;
  author: string;
  envelope: string;
  index: number;
};
/** One hop of a sealed envelope: the body and the capsules this envelope
 * holds for `recipients`. `targets` names the members a coordinator forwards
 * to; their capsules must be among the recipients'. */
export async function sealedFrame(
  digest: (id: string) => Promise<MemberDigest>,
  header: SealedHeader,
  sealed: SealedEnvelope,
  recipients: readonly string[],
  targets?: readonly string[],
): Promise<DynamicFrame | undefined> {
  const capsules: [string, Uint8Array][] = [];
  for (const id of recipients) {
    const name = (await digest(id)).hex;
    const capsule = sealed.capsules.get(name);
    if (capsule) capsules.push([name, capsule]);
  }
  if (!capsules.length) return;
  return packSealed(
    { ...header, ...(targets?.length ? { targets: [...targets] } : {}) },
    sealed.body,
    capsules,
  );
}
/** What a coordinator sends one target: the body and that target's capsule. */
export function forwardedFrame(
  f: DynamicFrame,
  parts: SealedParts,
  name: string,
): DynamicFrame | undefined {
  const capsule = parts.capsules.get(name);
  if (!capsule) return;
  return packSealed(
    {
      kind: f.kind,
      head: f.head,
      epoch: f.epoch,
      author: f.author,
      envelope: f.envelope,
      index: f.index,
    },
    parts.body,
    [[name, capsule]],
  );
}

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
/** The sealed plaintext of a text: the author's signed record. */
export const packSignedText = (signed: unknown) =>
  encoder.encode(JSON.stringify(signed));
export const readSignedText = (plain: Uint8Array): unknown =>
  JSON.parse(decoder.decode(plain));
/** The sealed plaintext of a file write: the signed record, then SDK cells. */
export function packSignedWrite(signed: unknown, bytes: Uint8Array) {
  const json = encoder.encode(JSON.stringify(signed));
  const out = new Uint8Array(4 + json.length + bytes.length);
  new DataView(out.buffer).setUint32(0, json.length);
  out.set(json, 4);
  out.set(bytes, 4 + json.length);
  return out;
}
export function readSignedWrite(plain: Uint8Array): {
  signed: unknown;
  bytes: Uint8Array<ArrayBuffer>;
} {
  if (plain.length < 4) throw new Error("Invalid sealed file write.");
  const length = new DataView(
    plain.buffer,
    plain.byteOffset,
    plain.byteLength,
  ).getUint32(0);
  if (4 + length > plain.length) throw new Error("Invalid sealed file write.");
  return {
    signed: JSON.parse(decoder.decode(plain.subarray(4, 4 + length))),
    bytes: Uint8Array.from(plain.subarray(4 + length)),
  };
}
