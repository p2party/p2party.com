import words from "../protocol/roomWordlist.json";

// This is the named-room SDK's ordered English list. A room name may also
// contain words outside the list. Completion never validates or submits it.
const separator = /[\s\p{Pd}_]/u;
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
  const previous = value
    .slice(0, start)
    .split(/[\s\p{Pd}_]+/u)
    .filter(Boolean).length;
  if (previous >= maxWords) return;
  const token = value.slice(start, end).toLowerCase();
  const matches = words
    .filter((word) => word.startsWith(prefix) && word !== token)
    .slice(0, 4);
  if (!matches.length) return;
  return {
    start,
    end,
    matches,
    appendSpace: end === value.length && previous + 1 < Math.min(maxWords, 4),
  };
}
