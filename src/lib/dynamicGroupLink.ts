import type { GeneratedSessionIdentity, P2PartySession } from "p2party/session";
import type { RollingMember } from "./rollingGroupMembership";
import { ROLLING_MAX_MEMBERS } from "./rollingGroupRecords";
import {
  VolunteerLink,
  Inbox,
  HELLO,
  ROOT,
  CHUNK,
  packet,
  readSdkMessage,
  sendSdkMessage,
  until,
  unhex,
  type VolunteerDescription,
} from "./volunteerChannels";
import { PRIVATE_SESSION_POLICY } from "./volunteerTransport";
const encoder = new TextEncoder(),
  decoder = new TextDecoder("utf-8", { fatal: true });
const MAX_CONTROL_BYTES = 56 * 1024;
export type DynamicFrame = { kind: string; [key: string]: unknown };
type Runtime = {
  sdk: typeof import("p2party/session");
  identity: GeneratedSessionIdentity;
  own: RollingMember;
  certificate: RTCCertificate;
  wasmBinary: ArrayBuffer;
  groupId: string;
  anchor: string;
  useStun: boolean;
};
export class DynamicGroupLink {
  peer?: RollingMember;
  readonly link: VolunteerLink;
  private readonly inbox = new Inbox(
    4 * ROLLING_MAX_MEMBERS,
    2 * ROLLING_MAX_MEMBERS * 65_536,
  );
  private readonly stopped = new AbortController();
  private session?: P2PartySession;
  private authenticating = false;
  private pending = 0;
  private writes: Promise<void> = Promise.resolve();
  get ready() {
    return !!this.session && !this.stopped.signal.aborted;
  }
  constructor(
    private runtime: Runtime,
    private offerer: boolean,
    private callbacks: {
      frame: (edge: DynamicGroupLink, value: DynamicFrame) => Promise<void>;
      ready: (edge: DynamicGroupLink) => Promise<void>;
      down: (edge: DynamicGroupLink, why: string) => void;
    },
  ) {
    this.link = new VolunteerLink({
      label: "p2party-incremental-group-v2",
      useStun: runtime.useStun,
      certificate: runtime.certificate,
      initiator: offerer,
      onRecord: (record) => {
        if (![HELLO, ROOT, CHUNK].includes(record[0]))
          throw new Error("Unrecognized private group record.");
        this.inbox.push(record);
      },
      onFailure: (why) => this.close(why),
    });
  }
  description(type: "offer" | "answer") {
    return this.link.local(type, this.stopped.signal);
  }
  async accept(
    contact: RollingMember,
    description: VolunteerDescription,
    type: "offer" | "answer",
  ) {
    if (this.peer)
      throw new Error("A description was already applied to this link.");
    await this.link.remote(
      description,
      type,
      this.stopped.signal,
      contact.fingerprint,
    );
    this.peer = contact;
  }
  start() {
    if (this.authenticating || !this.peer) return;
    this.authenticating = true;
    void this.authenticate(this.peer).catch(() =>
      this.close("Could not verify or reach the peer."),
    );
  }
  private async authenticate(remote: RollingMember) {
    const r = this.runtime,
      signal = this.stopped.signal;
    // A guest can hand the manual answer back at any point in the invitation
    // window. The offerer can time connectivity once it has applied that answer.
    let timeout = this.offerer
      ? setTimeout(() => this.close("The peer connection timed out."), 20_000)
      : undefined;
    try {
      await until(this.link.opened.promise, signal);
      clearTimeout(timeout);
      timeout = setTimeout(
        () => this.close("The peer handshake timed out."),
        30_000,
      );
      const session = await r.sdk.createSession({
        role: this.offerer ? "initiator" : "responder",
        identity: r.identity,
        peerIdentityEd25519PublicKey: unhex(remote.identity),
        channel: {
          channelId: encoder.encode(
            "p2party/incremental-group/v2/" + r.groupId + "/" + r.anchor,
          ),
          localFingerprint: unhex(r.own.fingerprint),
          remoteFingerprint: unhex(remote.fingerprint),
        },
        transport: {
          send: (bytes) => {
            signal.throwIfAborted();
            this.link.send(packet(HELLO, bytes));
          },
          recv: () => this.inbox.read(HELLO, signal),
        },
        mode: PRIVATE_SESSION_POLICY.authMode,
        pqMode: PRIVATE_SESSION_POLICY.pqMode,
        crypto: { wasmBinary: r.wasmBinary },
      });
      if (signal.aborted) {
        await session.destroy();
        signal.throwIfAborted();
      }
      this.session = session;
      await this.callbacks.ready(this);
      void this.listen().catch(() =>
        this.close("The peer's group message could not be verified."),
      );
    } finally {
      clearTimeout(timeout);
    }
  }
  private async listen() {
    const signal = this.stopped.signal;
    while (!signal.aborted) {
      const bytes = await readSdkMessage(
        this.session!,
        this.inbox,
        signal,
        this.runtime.sdk.WIRE_CHUNK_FRAME_LEN,
      );
      if (bytes.length > MAX_CONTROL_BYTES)
        throw new Error("Oversized group message.");
      const item = JSON.parse(decoder.decode(bytes));
      if (
        !item ||
        typeof item !== "object" ||
        Array.isArray(item) ||
        typeof item.kind !== "string"
      )
        throw new Error("Invalid group message.");
      await this.callbacks.frame(this, item);
    }
  }
  async send(frame: DynamicFrame) {
    if (!this.ready || this.pending >= 12)
      throw new Error("This peer is unavailable or busy.");
    const bytes = encoder.encode(JSON.stringify(frame));
    if (bytes.length > MAX_CONTROL_BYTES)
      throw new Error("The group record exceeds the transport limit.");
    this.pending++;
    const write = this.writes.then(async () => {
      await this.link.writable(
        this.runtime.sdk.WIRE_CHUNK_FRAME_LEN + 66,
        this.stopped.signal,
      );
      await sendSdkMessage(this.session!, this.link, bytes, () =>
        this.stopped.signal.throwIfAborted(),
      );
    });
    this.writes = write.catch(() => {});
    try {
      await write;
    } finally {
      this.pending--;
    }
  }
  close(why = "The peer left.") {
    if (this.stopped.signal.aborted) return;
    this.stopped.abort(new Error(why));
    this.link.close();
    this.inbox.clear();
    if (this.session) void this.session.destroy().catch(() => {});
    this.callbacks.down(this, why);
  }
}
