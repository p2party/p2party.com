import { GroupTextQueue } from "./groupTextQueue";
import {
  freshGroupIdentity,
  groupIdentityId,
  groupPeerAuthentication,
  wipeGroupIdentity,
} from "./groupSigningIdentity";
import {
  PrivateGroupReceiveWindow,
  groupPayload,
  groupSequence,
} from "./privateGroupDelivery";
import { privateGroupDirect } from "./privateGroupDirect";
import type { P2PartySession } from "p2party/session";
import { loadSessionWasmBinary } from "../protocol/wasm";
import { roomCryptoEnabled } from "./inviteProblems";
import {
  VolunteerLink,
  Inbox,
  START,
  HELLO,
  MAX_HANDSHAKE_RECORD,
  ROOT,
  CHUNK,
  deadline,
  deferred,
  fingerprint,
  hex,
  unhex,
  packet,
  until,
  sendSdkMessage,
  readSdkMessage,
  type VolunteerDescription,
} from "./volunteerChannels";
import {
  certificatePin,
  introductionLifecycle,
  PRIVATE_SESSION_POLICY,
} from "./volunteerTransport";
import { VOLUNTEER_MAX_TEXT_BYTES } from "./volunteerLimits";
import {
  PRIVATE_GROUP_SEATS,
  validGroupId,
  privateGroupRoster,
  privateGroupBinding,
  type PrivateGroupSeat,
  type PrivateGroupGuestSeat,
  type PrivateGroupContact,
  type PrivateGroupRoster,
} from "./privateGroupRoster";
export type {
  PrivateGroupSeat,
  PrivateGroupGuestSeat,
  PrivateGroupContact,
} from "./privateGroupRoster";
export type PrivateGroupDescription = VolunteerDescription;
export type PrivateGroupStatus =
  | "waiting"
  | "authenticating"
  | "connecting"
  | "connected"
  | "guest-pair"
  | "failed"
  | "closed"
  | "expired";
export type PrivateGroupTopology = "hosted" | "direct" | "guest-pair";
export type PrivateGroupMessage = { from: PrivateGroupSeat; text: string };

const LABEL = "p2party-private-group-v1";
const GO = 1,
  GUEST_EDGE_READY = 4,
  ADMIT = 5,
  TEXT = 6,
  DIRECT_UP = 7,
  DIRECT_DOWN = 8,
  ACK = 9;
// Routed records share the existing DTLS links, keeping their original size.
// Local handshake/application tags and hosted guest-to-guest tags are disjoint.
const ROUTED = 16;
export const PRIVATE_GROUP_FORWARD_BYTES = 16 * 1024 * 1024;
const encoder = new TextEncoder(),
  decoder = new TextDecoder("utf-8", { fatal: true });
const guestSeats = ["guest1", "guest2"] as const;
export function newPrivateGroupId() {
  return hex(crypto.getRandomValues(new Uint8Array(16)));
}
type Options = {
  groupId: string;
  seat: PrivateGroupSeat;
  expiresAt?: number;
  useStun?: boolean;
  lookupUrls?: string[];
  directGuests?: boolean;
  onTopology?: (topology: PrivateGroupTopology) => void;
  onForward?: (stats: { records: number; bytes: number }) => void;
  onStatus?: (status: PrivateGroupStatus) => void;
  onError?: (reason: string) => void;
  onMessage?: (message: PrivateGroupMessage) => void;
};
export interface PrivateGroup {
  readonly contact: PrivateGroupContact;
  pinRoster(cards: readonly PrivateGroupContact[]): void;
  createOffer(guest: PrivateGroupGuestSeat): Promise<PrivateGroupDescription>;
  answerOffer(offer: PrivateGroupDescription): Promise<PrivateGroupDescription>;
  acceptAnswer(
    guest: PrivateGroupGuestSeat,
    answer: PrivateGroupDescription,
  ): Promise<void>;
  connect(): Promise<void>;
  send(text: string): Promise<void>;
  close(): void;
}
type Pair = {
  remote: PrivateGroupSeat;
  wire: Pick<VolunteerLink, "send">;
  inbox: Inbox;
  started: boolean;
  session?: P2PartySession;
};
type Edge = Pair & {
  link: VolunteerLink;
  peerStart: ReturnType<typeof deferred<void>>;
  seenStart: boolean;
  remoteApplied: boolean;
};

export async function createPrivateGroup(
  options: Options,
): Promise<PrivateGroup> {
  const { groupId, seat } = options;
  if (!validGroupId(groupId) || !PRIVATE_GROUP_SEATS.includes(seat))
    throw new Error("Invalid private group.");
  if (!roomCryptoEnabled(PRIVATE_SESSION_POLICY))
    throw new Error("This private group's cryptographic suite was retired.");
  const expires = deadline(options.expiresAt);
  const algorithm: EcKeyGenParams = { name: "ECDSA", namedCurve: "P-256" };
  const [sdk, wasmBinary, certificate] = await Promise.all([
    import("p2party/session"),
    loadSessionWasmBinary(),
    RTCPeerConnection.generateCertificate(algorithm),
  ]);
  const [ownPin, identity] = await Promise.all([
    certificatePin(certificate),
    freshGroupIdentity(wasmBinary),
  ]);
  function wipe() {
    wipeGroupIdentity(identity);
  }
  if (Date.now() >= expires) {
    wipe();
    throw new Error("The group invitation expired.");
  }
  const contact: PrivateGroupContact = Object.freeze({
    version: 1,
    groupId,
    seat,
    identity: groupIdentityId(identity),
    fingerprint: ownPin,
  });
  const edges = new Map<PrivateGroupSeat, Edge>(),
    authenticatedGuests = new Set<PrivateGroupSeat>();
  const admission = deferred<void>(),
    early: PrivateGroupMessage[] = [];
  let roster: PrivateGroupRoster | undefined,
    binding: Uint8Array | undefined,
    connection: Promise<void> | undefined;
  const guestPeer: Pair | undefined =
    seat === "host"
      ? undefined
      : {
          remote: seat === "guest1" ? "guest2" : "guest1",
          inbox: new Inbox(),
          started: false,
          wire: {
            send(record) {
              record[0] += ROUTED;
              edgeFor("host").link.send(record);
            },
          },
        };
  const hostGone = new AbortController(),
    reportingDirect = new Set<PrivateGroupSeat>();
  let hostOffline = false;
  let routing = false,
    forwardedBytes = 0,
    forwardedRecords = 0,
    nextSequence = 1n;
  const received = new Map<PrivateGroupSeat, PrivateGroupReceiveWindow>();
  const pending = new Map<
    PrivateGroupSeat,
    {
      sequence: bigint;
      done: ReturnType<typeof deferred<boolean>>;
      retry?: () => void;
    }
  >();
  const outgoingTexts = new GroupTextQueue();
  let guestTimer: ReturnType<typeof setTimeout> | undefined,
    admitted = false;
  const life = introductionLifecycle(
    {
      ...options,
      expiresAt: expires,
      onStatus: (s) => {
        if (s !== "forwarding" && s !== "complete") options.onStatus?.(s);
      },
    },
    () => {
      for (const awaiting of pending.values()) awaiting.done.resolve(false);
      hostGone.abort();
      directPath?.close(false);
      clearTimeout(guestTimer);
      wipe();
      early.length = 0;
      for (const edge of edges.values()) {
        edge.link.close();
        edge.inbox.clear();
        if (edge.session) void edge.session.destroy().catch(() => {});
      }
      edges.clear();
      guestPeer?.inbox.clear();
      if (guestPeer?.session) void guestPeer.session.destroy().catch(() => {});
    },
  );
  const fail = (why: string) => life.stop("failed", why);
  const directPath = guestPeer
    ? privateGroupDirect({
        initiator: seat === "guest1",
        enabled: options.directGuests === true,
        useStun: options.useStun,
        lookupUrls: options.lookupUrls ?? [],
        certificate,
        label: LABEL,
        frameLength: sdk.WIRE_CHUNK_FRAME_LEN,
        session: () => guestPeer.session!,
        remoteFingerprint: () => pins()[guestPeer.remote].fingerprint,
        check: life.check,
        textTag: TEXT,
        hosted: (tag, body) => write(guestPeer, tag, body),
        onText: (cell) => dispatch(guestPeer, cell),
        ackTag: ACK,
        onPath(up) {
          if (life.closed) return;
          if (hostOffline) {
            if (!up) fail("The remaining guest disconnected.");
            return;
          }
          options.onTopology?.(up ? "direct" : "hosted");
          if (!up) pending.get(guestPeer.remote)?.retry?.();
          void write(edgeFor("host"), up ? DIRECT_UP : DIRECT_DOWN).catch(() =>
            hostLeft("The host disconnected."),
          );
        },
      })
    : undefined;
  function hostLeft(reason: string) {
    if (life.closed || hostOffline) return;
    if (!admitted || !directPath?.active) {
      fail(reason);
      return;
    }
    hostOffline = true;
    hostGone.abort();
    pending.get("host")?.done.resolve(false);
    const host = edgeFor("host");
    host.link.close();
    host.inbox.clear();
    if (host.session) void host.session.destroy().catch(() => {});
    options.onTopology?.("guest-pair");
    options.onStatus?.("guest-pair");
  }
  function pins() {
    life.check();
    if (!roster) throw new Error("Pin all three contacts before connecting.");
    return roster;
  }
  function guestOnly(value: PrivateGroupGuestSeat) {
    if (seat !== "host" || !guestSeats.includes(value))
      throw new Error("Only the host can offer a link to this guest.");
  }
  function edgeFor(remote: PrivateGroupSeat) {
    const edge = edges.get(remote);
    if (!edge) throw new Error("The group link is missing.");
    return edge;
  }
  function pairs(): Pair[] {
    return guestPeer ? [...edges.values(), guestPeer] : [...edges.values()];
  }
  function routed(edge: Edge, record: Uint8Array<ArrayBuffer>) {
    const tag = record[0] - ROUTED;
    if (
      (seat === "host" ? !edge.session : !edge.seenStart) ||
      !(
        (tag === HELLO &&
          record.length > 1 &&
          record.length <= MAX_HANDSHAKE_RECORD) ||
        (tag === ROOT && record.length === 65) ||
        (tag === CHUNK && record.length === sdk.WIRE_CHUNK_FRAME_LEN + 1)
      )
    )
      throw new Error("Invalid forwarded guest record.");
    if (seat === "host") {
      if (
        !routing ||
        (!admitted &&
          (forwardedRecords >= 1024 ||
            forwardedBytes + record.length > PRIVATE_GROUP_FORWARD_BYTES))
      )
        throw new Error("This group's forwarding allowance was reached.");
      edgeFor(edge.remote === "guest1" ? "guest2" : "guest1").link.send(record);
      forwardedBytes += record.length;
      forwardedRecords++;
      options.onForward?.({ records: forwardedRecords, bytes: forwardedBytes });
    } else {
      record[0] = tag;
      guestPeer!.inbox.push(record);
    }
  }
  function makeEdge(remote: PrivateGroupSeat, initiator: boolean) {
    life.check();
    if (remote === seat || edges.has(remote) || edges.size >= 2)
      throw new Error("This group link already exists.");
    const peerStart = deferred<void>(),
      inbox = new Inbox();
    const link = new VolunteerLink({
      initiator,
      certificate,
      useStun: options.useStun,
      lookupUrls: options.lookupUrls ?? [],
      label: LABEL,
      onFailure: remote === "host" ? hostLeft : fail,
      onRecord(record) {
        life.check();
        if (record[0] >= ROUTED) {
          routed(edge, record);
          return;
        }
        if (
          record[0] === START &&
          record.length === 2 &&
          record[1] === PRIVATE_GROUP_SEATS.indexOf(remote) &&
          !edge.seenStart
        ) {
          edge.seenStart = true;
          peerStart.resolve();
          return;
        }
        if (
          !edge.seenStart ||
          (record[0] !== HELLO && record[0] !== ROOT && record[0] !== CHUNK)
        )
          throw new Error("Unexpected group record.");
        inbox.push(record);
      },
    });
    const edge: Edge = {
      remote,
      link,
      wire: link,
      inbox,
      peerStart,
      started: false,
      seenStart: false,
      remoteApplied: false,
    };
    edges.set(remote, edge);
    return edge;
  }
  function trackOpen(edge: Edge) {
    const timer = setTimeout(
      () => fail("A group link did not open within 20 seconds."),
      20_000,
    );
    void until(edge.link.opened.promise, life.signal).then(
      () => clearTimeout(timer),
      () => clearTimeout(timer),
    );
  }
  async function apply(
    edge: Edge,
    description: PrivateGroupDescription,
    type: "offer" | "answer",
  ) {
    const expected = pins()[edge.remote].fingerprint;
    // A substituted card can be discarded without consuming the intended seat.
    if (fingerprint(description, type) !== expected)
      throw new Error(
        "The certificate does not match the pinned group member.",
      );
    if (edge.remoteApplied)
      throw new Error("The group description was already applied.");
    edge.remoteApplied = true;
    try {
      await edge.link.remote(description, type, life.signal, expected);
    } catch (error) {
      fail("The private group description could not be applied.");
      throw error;
    }
  }
  async function write(edge: Pair, tag: number, body?: Uint8Array) {
    life.check();
    if (!edge.session)
      throw new Error("The group member is not authenticated.");
    const cell = packet(tag, body);
    if (
      (tag === TEXT || tag === ACK) &&
      edge === guestPeer &&
      directPath?.active
    )
      await directPath.send(cell);
    else await sendSdkMessage(edge.session, edge.wire, cell, life.check);
  }
  function admit() {
    life.check();
    if (admitted || pairs().length !== 2 || pairs().some((e) => !e.session))
      throw new Error("The roster is not fully authenticated.");
    admitted = true;
    clearTimeout(guestTimer);
    life.direct();
    options.onTopology?.("hosted");
    options.onStatus?.("connected");
    directPath?.admit();
    for (const message of early.splice(0)) options.onMessage?.(message);
    admission.resolve();
  }
  function startGuestDeadline() {
    if (guestTimer === undefined)
      guestTimer = setTimeout(
        () =>
          fail(
            "The two guests could not authenticate through the host within 45 seconds.",
          ),
        45_000,
      );
  }
  async function dispatch(edge: Pair, cell: Uint8Array) {
    life.check();
    const tag = cell[0],
      body = cell.subarray(1),
      from = edge.remote;
    if (tag === ACK) {
      if (body.length !== 8)
        throw new Error("Invalid delivery acknowledgment.");
      const waiting = pending.get(from);
      if (waiting?.sequence === groupSequence(body)) waiting.done.resolve(true);
      return;
    }
    if (tag === TEXT) {
      if (body.length <= 8 || body.length > 8 + VOLUNTEER_MAX_TEXT_BYTES)
        throw new Error("Invalid group message.");
      const sequence = groupSequence(body),
        window = received.get(from) ?? new PrivateGroupReceiveWindow();
      received.set(from, window);
      const disposition = window.accept(sequence);
      if (disposition === "stale") return;
      if (disposition === "new") {
        const message = { from, text: decoder.decode(body.subarray(8)) };
        if (admitted) options.onMessage?.(message);
        else if (
          pairs().length === 2 &&
          pairs().every((e) => e.session) &&
          early.length < 4
        )
          early.push(message);
        else throw new Error("Message arrived before group authentication.");
      }
      // A repeated authenticated message receives another acknowledgment, but
      // its content is delivered to the application exactly once.
      try {
        await write(edge, ACK, groupPayload(sequence));
      } catch (error) {
        if (edge === guestPeer && !hostOffline && !life.closed) {
          await sendSdkMessage(
            edge.session!,
            edge.wire,
            packet(ACK, groupPayload(sequence)),
            life.check,
          );
        } else throw error;
      }
      return;
    }
    if (
      edge === guestPeer &&
      directPath &&
      (await directPath.control(tag, body))
    )
      return;
    if (
      admitted &&
      seat === "host" &&
      !body.length &&
      (tag === DIRECT_UP || tag === DIRECT_DOWN)
    ) {
      if (tag === DIRECT_UP) reportingDirect.add(from);
      else reportingDirect.delete(from);
      if (reportingDirect.size === 2) options.onTopology?.("direct");
      else if (tag === DIRECT_DOWN) options.onTopology?.("hosted");
      return;
    }
    if (admitted) throw new Error("Unexpected control after group admission.");
    if (
      tag === GO &&
      guestPeer &&
      from === "host" &&
      !body.length &&
      !guestPeer.started
    ) {
      startGuestDeadline();
      void authenticate(guestPeer).catch(() =>
        fail("The other guest could not be authenticated through the host."),
      );
      return;
    }
    if (
      tag === GUEST_EDGE_READY &&
      seat === "host" &&
      routing &&
      !body.length &&
      !authenticatedGuests.has(from)
    ) {
      authenticatedGuests.add(from);
      if (authenticatedGuests.size === 2) {
        await Promise.all(
          guestSeats.map((guest) => write(edgeFor(guest), ADMIT)),
        );
        admit();
      }
      return;
    }
    if (tag === ADMIT && seat !== "host" && from === "host" && !body.length) {
      admit();
      return;
    }
    throw new Error("Unexpected private group control.");
  }
  async function listen(edge: Pair) {
    const signal =
      seat === "host"
        ? life.signal
        : AbortSignal.any([life.signal, hostGone.signal]);
    try {
      while (!signal.aborted) {
        const cell = await readSdkMessage(
          edge.session!,
          edge.inbox,
          signal,
          sdk.WIRE_CHUNK_FRAME_LEN,
        );
        await dispatch(edge, cell);
      }
    } catch {
      if (!life.closed && !hostOffline)
        fail("A group message or signaling record could not be authenticated.");
    }
  }
  async function authenticate(edge: Pair) {
    const trusted = pins()[edge.remote];
    if (edge.started)
      throw new Error("Group authentication was already started.");
    edge.started = true;
    if (edge !== guestPeer) {
      const physical = edgeFor(edge.remote);
      await until(physical.link.opened.promise, life.signal);
      life.check();
      physical.link.send(
        packet(START, Uint8Array.of(PRIVATE_GROUP_SEATS.indexOf(seat))),
      );
      await until(physical.peerStart.promise, life.signal);
    }
    const timer = setTimeout(
      () => fail("A private group handshake exceeded 30 seconds."),
      30_000,
    );
    try {
      const session = await sdk.createSession({
        role:
          PRIVATE_GROUP_SEATS.indexOf(seat) <
          PRIVATE_GROUP_SEATS.indexOf(edge.remote)
            ? "initiator"
            : "responder",
        identity,
        ...(await groupPeerAuthentication(identity, trusted.identity)),
        mode: PRIVATE_SESSION_POLICY.authMode,
        pqMode: PRIVATE_SESSION_POLICY.pqMode,
        channel: {
          channelId: binding!,
          localFingerprint: unhex(ownPin),
          remoteFingerprint: unhex(trusted.fingerprint),
        },
        transport: {
          send: (bytes) => {
            life.check();
            edge.wire.send(packet(HELLO, bytes));
          },
          recv: () => edge.inbox.read(HELLO, life.signal),
        },
        crypto: { wasmBinary },
      });
      if (life.closed) {
        await session.destroy();
        life.check();
      }
      edge.session = session;
      // Each room-only identity authenticates two different pairwise SDK sessions.
      if (pairs().length === 2 && pairs().every((e) => e.session)) wipe();
      void listen(edge);
      if (seat !== "host" && edge.remote !== "host")
        await write(edgeFor("host"), GUEST_EDGE_READY);
    } finally {
      clearTimeout(timer);
    }
  }
  async function confirmed(edge: Pair, sequence: bigint, body: Uint8Array) {
    const done = deferred<boolean>(),
      viaDirect = edge === guestPeer && directPath?.active;
    let retried = false;
    function retry() {
      if (retried || !viaDirect || hostOffline || life.closed) return;
      retried = true;
      // Fresh SDK encryption of the same authenticated application sequence.
      void sendSdkMessage(
        edge.session!,
        edge.wire,
        packet(TEXT, body),
        life.check,
      ).catch(() => done.resolve(false));
    }
    pending.set(edge.remote, { sequence, done, retry });
    const retryTimer = setTimeout(retry, 2500),
      expiry = setTimeout(() => done.resolve(false), 10_000);
    try {
      try {
        await write(edge, TEXT, body);
      } catch (error) {
        if (!viaDirect || hostOffline) throw error;
        retry();
      }
      if (!(await until(done.promise, life.signal)))
        throw new Error(
          "Delivery was not confirmed. Some members may have received this message.",
        );
    } finally {
      clearTimeout(retryTimer);
      clearTimeout(expiry);
      pending.delete(edge.remote);
    }
  }
  async function connect() {
    const mapped =
      seat === "host" ? guestSeats.map((g) => edgeFor(g)) : [edgeFor("host")];
    if (mapped.some((e) => !e.remoteApplied))
      throw new Error("Apply the private answers before connecting.");
    options.onStatus?.("authenticating");
    await Promise.all(mapped.map(authenticate));
    options.onStatus?.("connecting");
    if (seat === "host") {
      startGuestDeadline();
      routing = true;
      await Promise.all(guestSeats.map((guest) => write(edgeFor(guest), GO)));
    }
    await until(admission.promise, life.signal);
  }
  options.onStatus?.("waiting");
  return {
    contact,
    pinRoster(cards) {
      life.check();
      const next = privateGroupRoster(contact, cards),
        encoded = privateGroupBinding(next);
      if (binding && hex(binding) !== hex(encoded))
        throw new Error("This group already has a pinned roster.");
      roster = next;
      binding = encoded;
    },
    async createOffer(guest) {
      life.check();
      guestOnly(guest);
      const edge = makeEdge(guest, true);
      try {
        return await edge.link.local("offer", life.signal);
      } catch (error) {
        fail("Could not gather a private group offer.");
        throw error;
      }
    },
    async answerOffer(offer) {
      if (seat === "host") throw new Error("Only guests answer the host.");
      if (fingerprint(offer, "offer") !== pins().host.fingerprint)
        throw new Error("This is not the pinned host's certificate.");
      const edge = makeEdge("host", false);
      try {
        await apply(edge, offer, "offer");
        return await edge.link.local("answer", life.signal);
      } catch (error) {
        fail("Could not answer the host's group offer.");
        throw error;
      }
    },
    async acceptAnswer(guest, answer) {
      guestOnly(guest);
      const edge = edgeFor(guest);
      await apply(edge, answer, "answer");
      trackOpen(edge);
    },
    connect() {
      pins();
      // A routine premature click must not consume the attempt.
      const needed: readonly PrivateGroupSeat[] =
        seat === "host" ? guestSeats : ["host"];
      if (needed.some((other) => !edges.get(other)?.remoteApplied))
        throw new Error("Finish the private offer and answer exchange first.");
      connection ??= connect().catch((error: unknown) => {
        if (!life.closed)
          fail("The private group could not authenticate all three members.");
        throw error;
      });
      return connection;
    },
    async send(text) {
      life.check();
      if (!admitted) throw new Error("Wait for all three group members.");
      if (!text || text.length > VOLUNTEER_MAX_TEXT_BYTES)
        throw new Error("Choose a shorter nonempty text.");
      const bytes = encoder.encode(text);
      if (bytes.length > VOLUNTEER_MAX_TEXT_BYTES)
        throw new Error("This message exceeds the UTF-8 byte limit.");
      const audience = hostOffline ? [guestPeer!] : pairs();
      return outgoingTexts.send(async () => {
        life.check();
        const sequence = nextSequence++,
          body = groupPayload(sequence, bytes);
        const deliveries = await Promise.allSettled(
          audience.map((edge) => confirmed(edge, sequence, body)),
        );
        if (deliveries.some((d) => d.status === "rejected"))
          throw new Error("Delivery was not confirmed by every member.");
      });
    },
    close() {
      life.stop("closed");
    },
  };
}
