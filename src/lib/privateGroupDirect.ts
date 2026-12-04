import type { P2PartySession } from "p2party/session";
import {
  VolunteerLink,
  Inbox,
  packet,
  readSdkMessage,
  sendSdkMessage,
  until,
  ROOT,
  CHUNK,
} from "./volunteerChannels";
import { VOLUNTEER_MAX_SDP } from "./volunteerLimits";

// These messages are encrypted by the already authenticated guest pair. The
// host forwards their padded records without learning the SDP or consent bits.
const WANT = 20,
  OFFER = 21,
  ANSWER = 22,
  CHALLENGE = 23,
  ECHO = 24;
const encoder = new TextEncoder(),
  decoder = new TextDecoder("utf-8", { fatal: true });
type DirectOptions = {
  initiator: boolean;
  enabled: boolean;
  useStun?: boolean;
  lookupUrls?: string[];
  certificate: RTCCertificate;
  label: string;
  frameLength: number;
  session: () => P2PartySession;
  remoteFingerprint: () => string;
  check: () => void;
  hosted: (tag: number, body?: Uint8Array) => Promise<void>;
  onPath: (up: boolean) => void;
  onText: (cell: Uint8Array) => Promise<void>;
  textTag: number;
  ackTag: number;
};
export function privateGroupDirect(o: DirectOptions) {
  const inbox = new Inbox(),
    stop = new AbortController();
  let link: VolunteerLink | undefined,
    seenWant = false,
    localConsent = false,
    wantSent = false;
  let pending: Uint8Array | undefined,
    peerChallenge = false,
    echoed = false,
    active = false,
    timer: ReturnType<typeof setTimeout> | undefined;
  function close(notify = true) {
    if (stop.signal.aborted) return;
    stop.abort(new Error("Direct guest path ended."));
    clearTimeout(timer);
    link?.close();
    inbox.clear();
    const wasAttempting = active || timer !== undefined;
    active = false;
    if (notify && wasAttempting) o.onPath(false);
  }
  function check() {
    o.check();
    stop.signal.throwIfAborted();
  }
  async function send(cell: Uint8Array) {
    check();
    if (!link) throw new Error("No direct guest channel.");
    await sendSdkMessage(o.session(), link, cell, check);
  }
  function createLink() {
    if (link || stop.signal.aborted)
      throw new Error("Duplicate direct guest attempt.");
    link = new VolunteerLink({
      initiator: o.initiator,
      certificate: o.certificate,
      label: o.label,
      useStun: o.useStun,
      lookupUrls: o.lookupUrls ?? [],
      onRecord(record) {
        if (record[0] !== ROOT && record[0] !== CHUNK)
          throw new Error("Invalid direct guest record.");
        inbox.push(record);
      },
      onFailure: () => close(),
    });
    timer ??= setTimeout(() => close(), 25_000);
    return link;
  }
  async function confirm() {
    await until(link!.opened.promise, stop.signal);
    pending = crypto.getRandomValues(new Uint8Array(16));
    await send(packet(CHALLENGE, pending));
    while (!stop.signal.aborted) {
      const cell = await readSdkMessage(
        o.session(),
        inbox,
        stop.signal,
        o.frameLength,
      );
      check();
      const body = cell.subarray(1);
      if (cell[0] === CHALLENGE && !peerChallenge && body.length === 16) {
        peerChallenge = true;
        await send(packet(ECHO, body));
      } else if (
        cell[0] === ECHO &&
        !echoed &&
        body.length === 16 &&
        pending.every((v, i) => v === body[i])
      ) {
        echoed = true;
      } else if (
        (cell[0] === o.textTag || cell[0] === o.ackTag) &&
        peerChallenge
      ) {
        await o.onText(cell);
      } else throw new Error("Direct guest key confirmation failed.");
      if (!active && echoed && peerChallenge) {
        active = true;
        clearTimeout(timer);
        o.onPath(true);
      }
    }
  }
  async function agree() {
    if (stop.signal.aborted || !localConsent || !o.enabled) return;
    if (!wantSent) {
      wantSent = true;
      await o.hosted(WANT);
    }
    if (seenWant) timer ??= setTimeout(() => close(), 25_000);
    if (o.initiator && seenWant && !link) {
      const offer = await createLink().local("offer", stop.signal);
      await o.hosted(OFFER, encoder.encode(offer.sdp));
    }
  }
  return {
    get active() {
      return active;
    },
    admit() {
      localConsent = true;
      void agree().catch(() => close());
    },
    async control(tag: number, body: Uint8Array) {
      if (tag !== WANT && tag !== OFFER && tag !== ANSWER) return false;
      if (stop.signal.aborted || !o.enabled) return true;
      try {
        if (tag === WANT) {
          if (seenWant || body.length)
            throw new Error("Unexpected direct consent.");
          seenWant = true;
          await agree();
        } else {
          if (
            !localConsent ||
            !seenWant ||
            !wantSent ||
            !body.length ||
            body.length > VOLUNTEER_MAX_SDP
          )
            throw new Error("Unexpected direct description.");
          const sdp = decoder.decode(body);
          if (tag === OFFER && !o.initiator) {
            const pc = createLink();
            await pc.remote(
              { type: "offer", sdp },
              "offer",
              stop.signal,
              o.remoteFingerprint(),
            );
            const answer = await pc.local("answer", stop.signal);
            await o.hosted(ANSWER, encoder.encode(answer.sdp));
          } else if (
            tag === ANSWER &&
            o.initiator &&
            link &&
            !link.pc.remoteDescription
          ) {
            await link.remote(
              { type: "answer", sdp },
              "answer",
              stop.signal,
              o.remoteFingerprint(),
            );
          } else throw new Error("Unexpected direct description.");
          void confirm().catch(() => close());
        }
      } catch {
        close();
      }
      return true;
    },
    send,
    close,
  };
}
