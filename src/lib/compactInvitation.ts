import { BASE64URL, fromBase64Url } from "@p2party/protocol";
import { MAX_BLIND_GROUP_CODE } from "@p2party/rooms";
import { installRoomByteEncoding } from "./roomByteEncoding";

// The SDK writes ASCII JSON inside base64url. Store the bytes of its quoted
// hex and base64url fields just once. All other JSON, including escaped
// operator names, stays byte-for-byte intact. The SDK still reads and checks
// the full original invitation. A dot cannot occur in an older payload.
const PREFIX = "1.";
const FIRST_TAG = 0x80;
const FIELDS = [
  { bytes: 16, hex: true },
  { bytes: 32, hex: true },
  { bytes: 64, hex: true },
  { bytes: 65, hex: true },
  { bytes: 32, hex: false },
  { bytes: 64, hex: false },
  { bytes: 72, hex: false },
];
// A new room's anchor and parent are the same digest.
const REPEAT = FIRST_TAG + FIELDS.length;
const MAX_BYTES = (MAX_BLIND_GROUP_CODE * 3) / 4;

export function compactInvitation(payload: string): string {
  if (payload.length > MAX_BLIND_GROUP_CODE) return payload;
  try {
    // A native deep link can arrive before the lazy room bundle loads.
    installRoomByteEncoding();
    const raw = fromBase64Url(payload);
    if (raw.some((byte) => byte >= FIRST_TAG)) return payload;
    let previous = "";
    const packed = String.fromCharCode(...raw).replace(
      /"([A-Za-z0-9_-]{32,130})"/g,
      (quoted: string, value: string) => {
        if (quoted === previous) return String.fromCharCode(REPEAT);
        const index = FIELDS.findIndex(({ hex, bytes }) =>
          hex
            ? value.length === 2 * bytes && /^[0-9a-f]+$/.test(value)
            : value.length === Math.ceil((4 * bytes) / 3),
        );
        if (index < 0) return quoted;
        const { hex } = FIELDS[index];
        const bytes = hex
          ? Uint8Array.fromHex(value)
          : Uint8Array.fromBase64(value, BASE64URL);
        // A name can look like a byte field but have nonzero padding bits.
        // Only substitute a value whose spelling is exactly recoverable.
        if (!hex && bytes.toBase64(BASE64URL) !== value) return quoted;
        previous = quoted;
        return String.fromCharCode(FIRST_TAG + index, ...bytes);
      },
    );
    const short =
      PREFIX +
      Uint8Array.from(packed, (c) => c.charCodeAt(0)).toBase64(BASE64URL);
    return short.length < payload.length ? short : payload;
  } catch {
    // Keep an unfamiliar SDK encoding in its original form.
    return payload;
  }
}

export function expandInvitation(payload: string): string | undefined {
  if (!payload.startsWith(PREFIX)) return payload;
  if (payload.length > MAX_BLIND_GROUP_CODE) return;
  try {
    installRoomByteEncoding();
    const packed = fromBase64Url(payload.slice(PREFIX.length));
    let raw = "";
    let previous = "";
    for (let i = 0; i < packed.length;) {
      const tag = packed[i++];
      if (tag < FIRST_TAG) raw += String.fromCharCode(tag);
      else if (tag === REPEAT) {
        if (!previous) return;
        raw += previous;
      } else {
        const field = FIELDS[tag - FIRST_TAG];
        if (!field || i + field.bytes > packed.length) return;
        const bytes = packed.subarray(i, i + field.bytes);
        i += field.bytes;
        previous =
          '"' + (field.hex ? bytes.toHex() : bytes.toBase64(BASE64URL)) + '"';
        raw += previous;
      }
      if (raw.length > MAX_BYTES) return;
    }
    const original = new TextEncoder().encode(raw).toBase64(BASE64URL);
    if (compactInvitation(original) === payload) return original;
  } catch {
    // An invalid compact fragment cannot be used as an invitation.
  }
}
