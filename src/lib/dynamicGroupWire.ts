import { ROLLING_VERSION } from "./rollingGroupProtocol";

export type DynamicFrame = {
  kind: string;
  bytes?: Uint8Array<ArrayBuffer>;
  [key: string]: unknown;
};
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
// JSON control records begin with "{". File writes use a zero tag and a
// length-prefixed copy of the same signed routing header, followed by SDK bytes.
export function encodeGroupFrame(frame: DynamicFrame): Uint8Array<ArrayBuffer> {
  const { bytes, ...header } = frame;
  const json = encoder.encode(JSON.stringify(header));
  if (frame.kind !== "group-file") {
    if (bytes !== undefined) throw Error("Unexpected binary group data.");
    return json;
  }
  if (!bytes) throw Error("Missing file data.");
  const output = new Uint8Array(5 + json.length + bytes.length);
  new DataView(output.buffer).setUint32(1, json.length);
  output.set(json, 5);
  output.set(bytes, 5 + json.length);
  return output;
}
export function decodeGroupFrame(data: Uint8Array<ArrayBuffer>): DynamicFrame {
  const binary = data[0] === 0;
  let header = data;
  let body: Uint8Array<ArrayBuffer> | undefined;
  if (binary) {
    if (data.length < 6) throw Error("Incomplete file frame.");
    const end =
      5 +
      new DataView(data.buffer, data.byteOffset, data.byteLength).getUint32(1);
    if (end > data.length) throw Error("Incomplete file frame.");
    header = data.subarray(5, end);
    body = data.subarray(end);
  }
  const frame = JSON.parse(decoder.decode(header));
  if (
    !frame ||
    typeof frame !== "object" ||
    Array.isArray(frame) ||
    typeof frame.kind !== "string" ||
    Object.hasOwn(frame, "bytes") ||
    (frame.kind === "group-file") !== binary
  )
    throw Error("Invalid group message.");
  if (body) frame.bytes = body;
  return frame;
}

// Each piece is one independently authenticated SDK envelope on the ordered
// data channel. Only the current room member count can increase the budget for
// records about that roster. Histories use certificate/vote pages separately.
export const GROUP_PIECE_BYTES = 48 * 1024;
const HEADER = 9;
const BODY = GROUP_PIECE_BYTES - HEADER;
export const GROUP_WIRE_CREDIT = 6;
export const GROUP_VOTES_PER_PAGE = 48;
export const GROUP_WINDOW = 4;
export const groupFrameBudget = (members: number) =>
  2 * 1024 * 1024 + 1024 * members;
export function* groupPieces(bytes: Uint8Array) {
  for (let offset = 0; offset < bytes.length; offset += BODY) {
    const data = bytes.subarray(offset, offset + BODY),
      piece = new Uint8Array(HEADER + data.length);
    const fields = new DataView(piece.buffer);
    fields.setUint8(0, ROLLING_VERSION);
    fields.setUint32(1, bytes.length);
    fields.setUint32(5, offset);
    piece.set(data, HEADER);
    yield piece;
  }
}
export class GroupAssembler {
  private buffer?: Uint8Array<ArrayBuffer>;
  private offset = 0;
  push(piece: Uint8Array, budget: number): Uint8Array<ArrayBuffer> | undefined {
    if (piece.length <= HEADER || piece.length > GROUP_PIECE_BYTES)
      throw Error("Invalid authenticated group piece.");
    const d = new DataView(piece.buffer, piece.byteOffset, piece.byteLength),
      total = d.getUint32(1),
      offset = d.getUint32(5);
    const body = piece.subarray(HEADER);
    if (
      d.getUint8(0) !== ROLLING_VERSION ||
      total > budget ||
      offset !== this.offset ||
      offset + body.length > total ||
      body.length !== Math.min(total - offset, BODY)
    )
      throw Error("Invalid group framing range.");
    if (offset === 0) this.buffer = new Uint8Array(total);
    if (this.buffer?.byteLength !== total)
      throw Error("Changed group frame length.");
    this.buffer.set(body, offset);
    this.offset += body.length;
    if (this.offset !== total) return;
    const result = this.buffer;
    this.buffer = undefined;
    this.offset = 0;
    return result;
  }
}
/** If the first manual description only exposes LAN/mDNS addresses, browser
 * peers on separate networks can benefit from a configured STUN lookup. */
export function needsPublicCandidate(sdp: string): boolean {
  return !sdp.split(/\r?\n/).some((line) => {
    if (!line.startsWith("a=candidate:")) return false;
    const f = line.split(/\s+/),
      ip = f[4]?.toLowerCase();
    if (f[7] === "srflx" || f[7] === "relay") return true;
    if (!ip) return false;
    if (ip.includes(":"))
      return /^[23][a-f0-9]{3}:/.test(ip) && !ip.startsWith("2001:db8:");
    const octets = ip.split(".").map(Number);
    if (
      octets.length !== 4 ||
      octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)
    )
      return false;
    const [a, b] = octets;
    return (
      a > 0 &&
      a < 224 &&
      a !== 10 &&
      a !== 127 &&
      !(a === 169 && b === 254) &&
      !(a === 172 && b >= 16 && b <= 31) &&
      !(a === 192 && b === 168) &&
      !(a === 100 && b >= 64 && b <= 127)
    );
  });
}
