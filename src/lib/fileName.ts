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
