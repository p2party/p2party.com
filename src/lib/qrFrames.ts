/**
 * A room code or a guest's reply is about two kilobytes, far more than one QR
 * code can carry in a form a phone camera reads across a table. So it plays as
 * a loop of small codes, each naming its place, and the reading side collects
 * them in any order until it has them all. The checksum only tells frames of
 * one text from another's; the room still checks the text itself.
 */

const MARK = "P2Q1";
/** A 100-byte payload plus the longest header fits QR version 7 at level M. */
export const FRAME_CHARACTERS = 100;
const MOST_FRAMES = 99;
// Keep supporting long codes that need larger frames to fit the 99 slots.
const MAX_FRAME_CHARACTERS = 180;
const FRAME = /^P2Q1\.([0-9a-f]{8})\.(\d{1,2})\.(\d{1,2})\.([\x20-\x7e]+)$/;
const PRINTABLE = /^[\x20-\x7e]+$/;

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let value = n;
  for (let bit = 0; bit < 8; bit++)
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

/** CRC-32 of printable ASCII, as eight hex digits. */
const checksum = (text: string) => {
  let crc = 0xffffffff;
  for (let i = 0; i < text.length; i++)
    crc = TABLE[(crc ^ text.charCodeAt(i)) & 0xff]! ^ (crc >>> 8);
  return ((crc ^ 0xffffffff) >>> 0).toString(16).padStart(8, "0");
};

/**
 * The codes to show, in order, again and again. A text that fits one code is
 * that code as it is, so any camera app reads it. Throws for text that is not
 * printable ASCII or too long to play: room codes and replies never are.
 */
export function qrFrames(
  text: string,
  size = Math.max(FRAME_CHARACTERS, Math.ceil(text.length / MOST_FRAMES)),
): string[] {
  if (!PRINTABLE.test(text)) throw RangeError("Not printable ASCII");
  if (size > MAX_FRAME_CHARACTERS)
    throw RangeError("Too long to play as codes");
  if (text.length <= size) return [text];
  const total = Math.ceil(text.length / size);
  if (total > MOST_FRAMES) throw RangeError("Too long to play as codes");
  // Near-equal parts, so every code is about the same size.
  const part = Math.ceil(text.length / total);
  const check = checksum(text);
  return Array.from(
    { length: total },
    (_, i) =>
      `${MARK}.${check}.${i + 1}.${total}.${text.slice(i * part, (i + 1) * part)}`,
  );
}

/** Where a reader is: `done` carries the whole text once every frame is in. */
export type FrameStep =
  { done: string } | { have: number; total: number } | undefined;

/**
 * Takes what each scanned code says and tells what it adds. Codes that are
 * not frames of this text start a new reading when they are frames, and are
 * the whole text when they are not: a code made by another app still pastes.
 */
export function frameReader(): (scanned: string) => FrameStep {
  let check = "";
  let total = 0;
  let parts = new Map<number, string>();
  return (scanned) => {
    const frame = FRAME.exec(scanned);
    if (!frame) return scanned.trim() ? { done: scanned.trim() } : undefined;
    const [, sum, at, count, part] = frame;
    const index = Number(at);
    const size = Number(count);
    if (!index || index > size || size < 2) return undefined;
    if (sum !== check || size !== total) {
      check = sum!;
      total = size;
      parts = new Map();
    }
    parts.set(index, part!);
    if (parts.size < total) return { have: parts.size, total };
    const text = Array.from({ length: total }, (_, i) => parts.get(i + 1)).join(
      "",
    );
    parts = new Map();
    // A frame misread past the code's own checks starts the reading again.
    return checksum(text) === check ? { done: text } : { have: 0, total };
  };
}
