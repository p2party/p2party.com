import { suggestRoomWords } from "@p2party/rooms/words";

// This is the SDK's ordered English list. A room name may also contain words
// outside the list. Completion never validates or submits it.
const separator = /[\s\p{Pd}_]/u;

/** A room's words as typed: compatibility forms folded, lower case, in order. */
export const roomWords = (value: string): string[] =>
  value
    .normalize("NFKC")
    .toLowerCase()
    .split(/[\s\p{Pd}_]+/u)
    .filter(Boolean);

export function roomWordCompletion(
  value: string,
  caret: number,
  selectionEnd: number,
  maxWords: number,
) {
  if (caret < 1 || caret > value.length || selectionEnd !== caret) return;
  let start = caret;
  while (start && !separator.test(value[start - 1]!)) start--;
  let end = caret;
  while (end < value.length && !separator.test(value[end]!)) end++;
  const prefix = value.slice(start, caret).normalize("NFKC").toLowerCase();
  if (!/^[a-z]+$/u.test(prefix) || prefix.length > 8) return;
  const previous = roomWords(value.slice(0, start)).length;
  if (previous >= maxWords) return;
  const token = value.slice(start, end).toLowerCase();
  const matches = suggestRoomWords(prefix, 5)
    .filter((word) => word !== token)
    .slice(0, 4);
  if (!matches.length) return;
  return {
    start,
    end,
    matches,
    appendSpace: end === value.length && previous + 1 < Math.min(maxWords, 4),
  };
}
