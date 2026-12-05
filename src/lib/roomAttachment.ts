import { useState } from "react";
import { openFileInApp } from "../protocol/nativeFiles";
import { NATIVE_BUILD, nativePlatform } from "./nativeShell";

/**
 * A file name another person chose, made safe to show and to save.
 *
 * The name arrives with the file and is entirely the sender's. Unicode
 * format characters let it lie: a right-to-left override (U+202E) makes
 * "invoice‮fdp.exe" display as "invoiceexe.pdf". Every place that shows
 * or saves a peer's file name goes through this one function, which:
 *
 * - removes control characters (\p{Cc}) and format characters (\p{Cf}): the
 *   bidirectional marks, embeddings, overrides and isolates (U+200E, U+200F,
 *   U+202A–U+202E, U+2066–U+2069) and all the rest, with one exception:
 * - the zero-width non-joiner and joiner (U+200C, U+200D) stay where they
 *   change how the text is written: between letters or marks of a script that
 *   writes with them (Arabic and Persian, Syriac, N'Ko, Mongolian and the
 *   Indic scripts), and the joiner inside an emoji sequence. Never between
 *   Latin, Greek or Cyrillic letters, at the start or end of the name, or
 *   after its last full stop;
 * - turns whitespace (line breaks and tabs included) into single spaces;
 * - shortens a long name in its middle, keeping the extension visible;
 * - falls back to "file" when nothing is left.
 */

export const FALLBACK_FILE_NAME = "file";

/** Longest name shown or saved, in user-perceived characters. */
export const MAX_FILE_NAME_LENGTH = 120;

/** Longest ending after the last full stop that is kept whole as an extension. */
const MAX_EXTENSION_LENGTH = 16;

const ZWNJ = 0x200c;
const ZWJ = 0x200d;

const CONTROL = /\p{Cc}/u;
const FORMAT = /\p{Cf}/u;
const WHITESPACE_CONTROL = /[\t\n\v\f\r\u0085]/u;

/** Letters and marks of the scripts that are written with joiners. */
const JOINING_SCRIPT =
  /[\p{Script_Extensions=Arabic}\p{Script_Extensions=Syriac}\p{Script_Extensions=Nko}\p{Script_Extensions=Mongolian}\p{Script_Extensions=Devanagari}\p{Script_Extensions=Bengali}\p{Script_Extensions=Gurmukhi}\p{Script_Extensions=Gujarati}\p{Script_Extensions=Oriya}\p{Script_Extensions=Tamil}\p{Script_Extensions=Telugu}\p{Script_Extensions=Kannada}\p{Script_Extensions=Malayalam}\p{Script_Extensions=Sinhala}]/u;
const LETTER_OR_MARK = /[\p{L}\p{M}]/u;

/** What may sit inside an emoji sequence between its pictographs. */
const PICTOGRAPH = /\p{Extended_Pictographic}/u;
const EMOJI_TAIL = /[️\p{Emoji_Modifier}]/u;

const writesWithJoiners = (character: string | undefined) =>
  character !== undefined &&
  LETTER_OR_MARK.test(character) &&
  JOINING_SCRIPT.test(character);

/** The pictograph a joiner follows, skipping a presentation selector or skin tone. */
const pictographBefore = (characters: string[], index: number): boolean => {
  let at = index - 1;
  while (at >= 0 && EMOJI_TAIL.test(characters[at])) at -= 1;
  return at >= 0 && PICTOGRAPH.test(characters[at]);
};

const keepsJoiner = (
  characters: string[],
  index: number,
  lastStop: number,
): boolean => {
  if (index === 0 || index === characters.length - 1) return false;
  if (lastStop !== -1 && index > lastStop) return false;
  const before = characters[index - 1];
  const after = characters[index + 1];
  if (writesWithJoiners(before) && writesWithJoiners(after)) return true;
  return (
    characters[index].codePointAt(0) === ZWJ &&
    pictographBefore(characters, index) &&
    PICTOGRAPH.test(after)
  );
};

const graphemes = (text: string): string[] =>
  Array.from(
    new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(text),
    ({ segment }) => segment,
  );

/** Cut in the middle, on character boundaries, keeping the extension. */
const bound = (name: string): string => {
  const parts = graphemes(name);
  if (parts.length <= MAX_FILE_NAME_LENGTH) return name;
  const stop = name.lastIndexOf(".");
  const extension =
    stop > 0 && name.length - stop - 1 <= MAX_EXTENSION_LENGTH
      ? name.slice(stop)
      : "";
  const stem = graphemes(extension ? name.slice(0, stop) : name);
  const room = MAX_FILE_NAME_LENGTH - graphemes(extension).length - 1;
  return `${stem.slice(0, room).join("").trimEnd()}…${extension}`;
};

export const displayFileName = (name: string): string => {
  // Controls and format characters out; whitespace controls become spaces.
  // The joiners stay for now: whether they may stay depends on their
  // neighbours once everything else around them has gone.
  const cleaned = Array.from(name, (character) => {
    const code = character.codePointAt(0);
    if (CONTROL.test(character))
      return WHITESPACE_CONTROL.test(character) ? " " : "";
    if (FORMAT.test(character) && code !== ZWNJ && code !== ZWJ) return "";
    return character;
  })
    .join("")
    .replace(/\s+/gu, " ")
    .trim();

  const characters = Array.from(cleaned);
  const lastStop = characters.lastIndexOf(".");
  const joined = characters
    .filter((character, index) => {
      const code = character.codePointAt(0);
      return (
        (code !== ZWNJ && code !== ZWJ) ||
        keepsJoiner(characters, index, lastStop)
      );
    })
    .join("")
    .replace(/\s+/gu, " ")
    .trim();

  if (joined.replace(/[.\s]/gu, "").length === 0) return FALLBACK_FILE_NAME;
  return bound(joined);
};

/**
 * Binary units, because that is what the transfer layer counts: chunk sizes,
 * the 65,490-byte cell and the 10 GiB message ceiling are all powers of two.
 *
 * One decimal below 10 so "1.4 MB" does not collapse to "1 MB", none above, so
 * a value sitting in a fixed-width row never jitters between widths as it
 * climbs.
 */
const UNITS = ["B", "KB", "MB", "GB", "TB"];

const unitExponent = (bytes: number): number =>
  Math.min(Math.floor(Math.log2(bytes) / 10), UNITS.length - 1);

export const formatBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const exponent = unitExponent(bytes);
  const value = bytes / 1024 ** exponent;
  const digits = exponent === 0 || value >= 10 ? 0 : 1;
  return `${value.toFixed(digits)} ${UNITS[exponent]}`;
};

/**
 * A message's size beside what it cost to send, where that is known. Cover
 * is not an afterthought here, so the wire figure is stated rather than
 * hidden: padding and per-recipient keys are why a 9-byte reply and a photo
 * can look alike, and they are paid for in bytes.
 */
export const sizeNote = (bytes: number, wireBytes = 0): string =>
  [
    formatBytes(bytes),
    wireBytes > 0 ? `${formatBytes(wireBytes)} on the wire` : undefined,
  ]
    .filter(Boolean)
    .join(" · ");

/**
 * The same bytes, in whatever unit and precision `reference` chose.
 *
 * For a climbing "x of y" the two halves must be commensurable: left to itself
 * the formatter walks 819 KB -> 1.2 MB -> 17 MB, and each step is a different
 * number of characters, so a bubble sized to its text twitches on every tick.
 * Pinned to the total's unit, the moving half can never be wider than the total
 * it counts towards, which makes the row's width a property of the file rather
 * than of how far along it is.
 */
export const formatBytesLike = (bytes: number, reference: number): string => {
  if (!Number.isFinite(reference) || reference <= 0) return formatBytes(bytes);
  const exponent = unitExponent(reference);
  const scaled = Math.max(0, bytes) / 1024 ** exponent;
  // Precision follows the reference too, so both halves round the same way.
  const digits = exponent === 0 || reference / 1024 ** exponent >= 10 ? 0 : 1;
  return `${scaled.toFixed(digits)} ${UNITS[exponent]}`;
};

/**
 * The file types this app hands to a viewer, each with the extension a native
 * copy is saved under: a browser tab on the web, the operating system's opener
 * on Android and iOS.
 *
 * A received file's MIME type follows the message type its sender chose, and
 * MessageType includes ImageSVG, CodeHTML and ExecutableAPK. On the web a
 * blob: URL inherits this page's origin, so a peer's .html or .svg opened in a
 * tab would run script against our localStorage and IndexedDB, which hold
 * identity and ratchet state. On Android and iOS the type picks the receiving
 * application: an APK goes to the package installer, HTML and SVG to a
 * browser. Only types that cannot carry script are listed. The audio and video
 * entries are the SDK's own (KnownMimeType), which is every type a read-back
 * file can carry.
 */
export const OPENABLE_TYPES: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/bmp": "bmp",
  "application/pdf": "pdf",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/aac": "aac",
  "audio/flac": "flac",
  "audio/webm": "webm",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "video/x-msvideo": "avi",
  "video/x-matroska": "mkv",
  "video/x-ms-wmv": "wmv",
  "video/x-flv": "flv",
};

/** The type without parameters, lower-cased, when it is allowlisted. */
export const openableMimeType = (type: string): string | undefined => {
  const mime = type.split(";", 1)[0].trim().toLowerCase();
  // image/svg+xml must never match: SVG is a script-bearing document.
  return Object.prototype.hasOwnProperty.call(OPENABLE_TYPES, mime)
    ? mime
    : undefined;
};

const voicePrefix = "recording-";
export function voiceRecordingName(type: string) {
  const extension = type.includes("mp4")
    ? "m4a"
    : type.includes("ogg")
      ? "ogg"
      : "webm";
  return voicePrefix + Date.now() + "." + extension;
}

export function roomAudioType(mime: string | undefined, name: string) {
  if (mime?.startsWith("audio/")) return mime;
  // The SDK's WebM type identifies the container. Recognize our recorder's files.
  if (
    mime === "video/webm" &&
    name.startsWith(voicePrefix) &&
    /^\d+\.webm$/u.test(name.slice(voicePrefix.length))
  )
    return "audio/webm";
}

/** Save a browser attachment or hand it to the native viewer. */
export async function downloadRoomFile(
  blob: Blob,
  filename: string,
): Promise<void> {
  if (NATIVE_BUILD && nativePlatform() !== "web") {
    return openFileInApp(blob, filename);
  }
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  try {
    link.href = objectUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
  }
}

/** Callers supply their copy of the attachment on demand. A browser file
 * picker or new tab must be opened in the click, before a slow storage read. */
export function useRoomFileActions(
  filename: string,
  read: () => Blob | Promise<Blob>,
) {
  const [error, setError] = useState("");
  const web = nativePlatform() === "web";
  const picker =
    typeof window !== "undefined" && web
      ? (
          window as Window & {
            showSaveFilePicker?: (options: {
              suggestedName: string;
            }) => Promise<{
              createWritable(): Promise<WritableStream<Uint8Array>>;
            }>;
          }
        ).showSaveFilePicker
      : undefined;
  const perform = (operation: () => Promise<void>) => async () => {
    setError("");
    try {
      await operation();
    } catch (cause) {
      if (!(cause instanceof Error && cause.name === "AbortError"))
        setError(
          cause instanceof Error && cause.message
            ? cause.message
            : "This device could not open or save the file.",
        );
    }
  };
  const download = perform(async () =>
    downloadRoomFile(await read(), filename),
  );
  const open = perform(async () => {
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    try {
      const file = await read();
      if (!openableMimeType(file.type)) {
        tab?.close();
        await downloadRoomFile(file, filename);
        return;
      }
      if (!tab)
        throw Error(
          "Your browser blocked the new tab. Allow pop-ups for this site, or use Download.",
        );
      const objectUrl = URL.createObjectURL(file);
      try {
        tab.location.replace(objectUrl);
      } finally {
        setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
      }
    } catch (cause) {
      tab?.close();
      throw cause;
    }
  });
  const saveAs =
    picker &&
    perform(async () => {
      const handle = await picker.call(window, { suggestedName: filename });
      const file = await read();
      await file.stream().pipeTo(await handle.createWritable());
    });
  return { download, open: web ? open : undefined, saveAs, error };
}
