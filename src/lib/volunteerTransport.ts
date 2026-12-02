import { readSigningIdentityId } from "p2party/contact-verifier";
import type { SigningAlgorithm } from "../protocol/contactSigning";
import {
  freshGroupIdentity,
  groupIdentityId,
  groupPeerAuthentication,
  wipeGroupIdentity,
} from "./groupSigningIdentity";
import type { P2PartySession } from "p2party/session";
import { sendSdkMessage, readSdkMessage } from "./volunteerChannels";
import { loadSessionWasmBinary } from "../protocol/wasm";
import { roomCryptoEnabled } from "./inviteProblems";
import { VOLUNTEER_MAX_TEXT_BYTES } from "./volunteerLimits";
import {
  START,
  READY,
  HELLO,
  MAX_HANDSHAKE_RECORD,
  ROOT,
  CHUNK,
  DONE,
  Inbox,
  VolunteerLink,
  assertRole,
  opposite,
  deadline,
  limitBytes,
  validateContact,
  deferred,
  fingerprint,
  unhex,
  packet,
  until,
  type VolunteerOptions,
  type VolunteerRole,
  type VolunteerStatus,
  type VolunteerDescription,
  type VolunteerContact,
} from "./volunteerChannels";
export * from "./volunteerLimits";
export type {
  VolunteerRole,
  VolunteerDescription,
  VolunteerContact,
  VolunteerStatus,
} from "./volunteerChannels";

export const PRIVATE_SESSION_POLICY = {
  wireVersion: 4,
  authMode: "nopin",
  pqMode: "hybrid-mlkem768",
} as const;
const NEGOTIATION_MS = 30_000;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export function introductionLifecycle(
  options: VolunteerOptions,
  end: () => void,
) {
  const expires = deadline(options.expiresAt);
  const controller = new AbortController();
  let bound = true;
  const timer = setTimeout(
    () => stop("expired", "This introduction expired."),
    expires - Date.now(),
  );
  function stop(status: VolunteerStatus, reason?: string) {
    if (controller.signal.aborted) return;
    clearTimeout(timer);
    controller.abort(new Error(reason ?? "The connection is closed."));
    end();
    options.onStatus?.(status);
    if (reason) options.onError?.(reason);
  }
  function check() {
    if (bound && Date.now() >= expires)
      stop("expired", "This introduction expired.");
    controller.signal.throwIfAborted();
  }
  return {
    signal: controller.signal,
    check,
    stop,
    direct() {
      check();
      clearTimeout(timer);
      bound = false;
    },
    get closed() {
      return controller.signal.aborted;
    },
  };
}

export type VolunteerRelay = {
  createOffer(role: VolunteerRole): Promise<VolunteerDescription>;
  acceptAnswer(
    role: VolunteerRole,
    description: VolunteerDescription,
  ): Promise<void>;
  close(): void;
};
type Leg = {
  link: VolunteerLink;
  start: boolean;
  done: boolean;
  application: number;
  answered: boolean;
};
export function createVolunteerRelay(
  options: VolunteerOptions & {
    maxBytes?: number;
    onStats?: (stats: { bytes: number; frames: number }) => void;
  } = {},
): VolunteerRelay {
  const budget = limitBytes(options.maxBytes);
  const legs = new Map<VolunteerRole, Leg>();
  const life = introductionLifecycle(options, () => {
    for (const leg of legs.values()) leg.link.close();
    legs.clear();
  });
  let bytes = 0,
    frames = 0,
    forwarding = false;
  const fail = (why: string) => life.stop("failed", why);
  function record(role: VolunteerRole, data: Uint8Array<ArrayBuffer>) {
    life.check();
    const own = legs.get(role)!,
      peer = legs.get(opposite(role));
    if (
      data[0] === START &&
      data.length === 2 &&
      data[1] === (role === "initiator" ? 0 : 1) &&
      !own.start
    ) {
      own.start = true;
      if (peer?.start) {
        forwarding = true;
        own.link.send(packet(READY));
        peer.link.send(packet(READY));
        options.onStatus?.("forwarding");
      }
      return;
    }
    if (!forwarding || !peer || own.done)
      throw new Error("Unexpected introduction record.");
    if (
      data[0] === DONE &&
      data.length === 1 &&
      own.application === 2 &&
      peer.application === 2
    ) {
      own.done = true;
      if (peer.done) life.stop("complete");
      return;
    }
    // One encrypted SDP description per endpoint. After that this route
    // cannot carry chat messages, even while the direct connection is opening.
    if (
      data[0] === HELLO &&
      data.length >= 2 &&
      data.length <= MAX_HANDSHAKE_RECORD &&
      own.application === 0
    ) {
      // SDK handshake records are bounded by the aggregate byte and frame caps below.
    } else if (data[0] === ROOT && data.length === 65 && own.application === 0)
      own.application = 1;
    else if (data[0] === CHUNK && data.length > 65 && own.application === 1)
      own.application = 2;
    else throw new Error("Unexpected introduction record.");
    if (frames >= 32 || bytes + data.length > budget)
      throw new Error("The volunteer's introduction limit was reached.");
    peer.link.send(data);
    bytes += data.length;
    frames++;
    options.onStats?.({ frames, bytes });
  }
  options.onStatus?.("waiting");
  return {
    async createOffer(role) {
      life.check();
      assertRole(role);
      if (legs.has(role))
        throw new Error("An offer already exists for this endpoint.");
      const link = new VolunteerLink({
        useStun: options.useStun,
        initiator: true,
        onRecord: (data) => record(role, data),
        onFailure: (message) => fail(message),
      });
      legs.set(role, {
        link,
        start: false,
        done: false,
        application: 0,
        answered: false,
      });
      try {
        return await link.local("offer", life.signal);
      } catch (error) {
        fail("Could not gather a volunteer link.");
        throw error;
      }
    },
    async acceptAnswer(role, description) {
      life.check();
      assertRole(role);
      const leg = legs.get(role);
      if (!leg || leg.answered)
        throw new Error("No unanswered offer for this endpoint.");
      fingerprint(description, "answer");
      leg.answered = true;
      try {
        await leg.link.remote(description, "answer", life.signal);
        const timer = setTimeout(
          () =>
            fail(
              "The endpoint could not reach the volunteer within 20 seconds.",
            ),
          20_000,
        );
        void until(leg.link.opened.promise, life.signal).then(
          () => clearTimeout(timer),
          () => clearTimeout(timer),
        );
      } catch (error) {
        fail("The browser could not apply this endpoint's answer.");
        throw error;
      }
    },
    close() {
      life.stop("closed");
    },
  };
}

export type VolunteerEndpoint = {
  readonly contact: VolunteerContact;
  pinPeer(contact: VolunteerContact): void;
  answerOffer(offer: VolunteerDescription): Promise<VolunteerDescription>;
  connect(): Promise<void>;
  send(text: string): Promise<void>;
  close(): void;
};

export async function certificatePin(
  certificate: RTCCertificate,
): Promise<string> {
  // createOffer exposes the certificate fingerprint locally. ICE gathering
  // starts only at setLocalDescription, which this temporary peer never calls.
  const pc = new RTCPeerConnection({
    iceServers: [],
    certificates: [certificate],
  });
  try {
    pc.createDataChannel("certificate");
    const offer = await pc.createOffer();
    return fingerprint({ type: "offer", sdp: offer.sdp ?? "" }, "offer");
  } finally {
    pc.close();
  }
}

export async function createVolunteerEndpoint(
  options: VolunteerOptions & {
    role: VolunteerRole;
    signingSuite?: SigningAlgorithm;
    onMessage?: (text: string) => void;
  },
): Promise<VolunteerEndpoint> {
  const role = options.role;
  assertRole(role);
  const expires = deadline(options.expiresAt);
  if (!roomCryptoEnabled(PRIVATE_SESSION_POLICY))
    throw new Error("This introduction's cryptographic suite was retired.");
  const certificateAlgorithm: EcKeyGenParams = {
    name: "ECDSA",
    namedCurve: "P-256",
  };
  const [sdk, wasmBinary, certificate] = await Promise.all([
    import("p2party/session"),
    loadSessionWasmBinary(),
    RTCPeerConnection.generateCertificate(certificateAlgorithm),
  ]);
  const [ownPin, identity] = await Promise.all([
    certificatePin(certificate),
    freshGroupIdentity(wasmBinary, options.signingSuite),
  ]);
  function forgetIdentity() {
    wipeGroupIdentity(identity);
  }
  if (expires <= Date.now()) {
    forgetIdentity();
    throw new Error("This introduction expired.");
  }
  const contact: VolunteerContact = Object.freeze({
    version: 1,
    role,
    identity: groupIdentityId(identity),
    fingerprint: ownPin,
  });
  let peer: VolunteerContact | undefined,
    hop: VolunteerLink | undefined,
    direct: VolunteerLink | undefined;
  let session: P2PartySession | undefined,
    connecting: Promise<void> | undefined;
  let negotiated = false,
    connected = false,
    sending = false,
    started = false,
    sawReady = false;
  const ready = deferred<void>(),
    routed = new Inbox(),
    chat = new Inbox();
  const life = introductionLifecycle({ ...options, expiresAt: expires }, () => {
    hop?.close();
    direct?.close();
    routed.clear();
    chat.clear();
    forgetIdentity();
    if (session) void session.destroy().catch(() => {});
  });
  const fail = (message: string) => life.stop("failed", message);

  async function sendSealed(link: VolunteerLink, bytes: Uint8Array) {
    return sendSdkMessage(session!, link, bytes, life.check);
  }
  async function receiveSealed(inbox: Inbox, signal: AbortSignal) {
    return readSdkMessage(session!, inbox, signal, sdk.WIRE_CHUNK_FRAME_LEN);
  }
  async function receiveChat() {
    try {
      while (!life.closed) {
        const bytes = await receiveSealed(chat, life.signal);
        life.check();
        if (!bytes.length || bytes.length > VOLUNTEER_MAX_TEXT_BYTES)
          throw new Error();
        options.onMessage?.(decoder.decode(bytes));
      }
    } catch {
      if (!life.closed) fail("The direct message could not be authenticated.");
    }
  }

  async function negotiate(contactPin: VolunteerContact, relay: VolunteerLink) {
    await until(relay.opened.promise, life.signal);
    life.check();
    started = true;
    relay.send(packet(START, Uint8Array.of(role === "initiator" ? 0 : 1)));
    await until(ready.promise, life.signal);
    const timer = setTimeout(
      () =>
        fail("The peers could not open a direct connection within 30 seconds."),
      NEGOTIATION_MS,
    );
    try {
      options.onStatus?.("authenticating");
      // The pinned, fresh public keys in a fixed role order name this one
      // session. The SDK binds both signing keys, DTLS pins and suite again.
      const orderedKeys =
        role === "initiator"
          ? [contact.identity, contactPin.identity]
          : [contactPin.identity, contact.identity];
      const established = await sdk.createSession({
        role,
        identity,
        ...(await groupPeerAuthentication(identity, contactPin.identity)),
        channel: {
          // Both 32-byte pins in role order; the SDK binds each suite in its transcript.
          channelId: unhex(
            orderedKeys
              .map((id) => readSigningIdentityId(id)!.publicKey)
              .join(""),
          ),
          localFingerprint: unhex(ownPin),
          remoteFingerprint: unhex(contactPin.fingerprint),
        },
        transport: {
          send: (bytes) => {
            life.check();
            relay.send(packet(HELLO, bytes));
          },
          recv: () => routed.read(HELLO, life.signal),
        },
        mode: PRIVATE_SESSION_POLICY.authMode,
        pqMode: PRIVATE_SESSION_POLICY.pqMode,
        crypto: { wasmBinary },
      });
      if (life.closed) {
        await established.destroy();
        life.check();
      }
      session = established;
      forgetIdentity();
      life.check();
      options.onStatus?.("connecting");
      const initiator = role === "initiator";
      direct = new VolunteerLink({
        useStun: options.useStun,
        certificate,
        initiator,
        onRecord: (record) => chat.push(record),
        onFailure: fail,
      });
      async function sendDescription(type: "offer" | "answer") {
        const description = await direct!.local(type, life.signal);
        await sendSealed(relay, encoder.encode(description.sdp));
      }
      async function readDescription(type: "offer" | "answer") {
        const sdp = decoder.decode(await receiveSealed(routed, life.signal));
        await direct!.remote(
          { type, sdp },
          type,
          life.signal,
          contactPin.fingerprint,
        );
      }
      if (initiator) {
        await sendDescription("offer");
        await readDescription("answer");
      } else {
        await readDescription("offer");
        await sendDescription("answer");
      }
      negotiated = true;
      await until(direct.opened.promise, life.signal);
      life.direct();
      connected = true;
      // A late volunteer disconnect cannot interrupt an already negotiated
      // path. DONE only releases the two introduction links.
      try {
        relay.send(packet(DONE));
      } catch {
        relay.close();
      }
      options.onStatus?.("connected");
      void receiveChat();
    } finally {
      clearTimeout(timer);
    }
  }

  options.onStatus?.("waiting");
  return {
    contact,
    pinPeer(value) {
      life.check();
      validateContact(value, opposite(role));
      if (value.identity === contact.identity || value.fingerprint === ownPin)
        throw new Error("Paste the other person's contact card.");
      if (
        peer &&
        (peer.identity !== value.identity ||
          peer.fingerprint !== value.fingerprint)
      )
        throw new Error("This introduction already has a pinned contact.");
      peer = { ...value };
    },
    async answerOffer(offer) {
      life.check();
      fingerprint(offer, "offer");
      if (hop)
        throw new Error("This endpoint already answered a volunteer link.");
      hop = new VolunteerLink({
        useStun: options.useStun,
        initiator: false,
        onRecord(data) {
          life.check();
          if (data.length === 1 && data[0] === READY && started && !sawReady) {
            sawReady = true;
            ready.resolve();
            return;
          }
          if (
            !sawReady ||
            negotiated ||
            (data[0] !== HELLO && data[0] !== ROOT && data[0] !== CHUNK)
          )
            throw new Error("Unexpected volunteer record.");
          routed.push(data);
        },
        onFailure(reason) {
          if (!negotiated) fail(reason);
          else hop?.close();
        },
      });
      try {
        await hop.remote(offer, "offer", life.signal);
        return await hop.local("answer", life.signal);
      } catch (error) {
        fail("The volunteer offer could not be answered.");
        throw error;
      }
    },
    connect() {
      life.check();
      if (!hop || !peer)
        throw new Error(
          "Answer a volunteer offer and pin the other person's contact first.",
        );
      connecting ??= negotiate(peer, hop).catch((error: unknown) => {
        if (!life.closed)
          fail("The contact check or direct connection failed.");
        throw error;
      });
      return connecting;
    },
    async send(text) {
      life.check();
      if (!connected || !direct)
        throw new Error("The direct channel is not ready.");
      if (!text || text.length > VOLUNTEER_MAX_TEXT_BYTES)
        throw new Error("Choose a shorter nonempty message.");
      const bytes = encoder.encode(text);
      if (bytes.length > VOLUNTEER_MAX_TEXT_BYTES)
        throw new Error("The message exceeds the UTF-8 byte limit.");
      if (sending) throw new Error("Wait for the previous message to send.");
      sending = true;
      try {
        await sendSealed(direct, bytes);
      } catch (error) {
        if (!life.closed)
          fail("The direct channel could not send the message.");
        throw error;
      } finally {
        sending = false;
      }
    },
    close() {
      life.stop("closed");
    },
  };
}
