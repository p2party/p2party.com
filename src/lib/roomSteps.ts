import type { ConnectionProblem, DoorNotice, LinkStep } from "p2party/room";
import { problemWords } from "./roomFailure";

/**
 * What the room page's progress line says while someone comes in, by link or
 * by words and a PIN, and what the room says when its words change. One
 * phrasing each. Problems are worded by problemWords (roomFailure.ts); these
 * are the steps and notices the SDK leaves to the page.
 */

/** How this browser is coming in. */
export type EntryWay = "link" | "words";

/**
 * A step of an entry, in the page's words. `detail` is the SDK's own plain
 * wording for the private introduction, a wait or a retry, and is shown as
 * it is.
 */
export function stepWords(
  way: EntryWay,
  // "direct": the operator gave no relay for this attempt, which stays direct.
  step: LinkStep | "direct",
  detail?: string,
  problem?: ConnectionProblem,
): string {
  switch (step) {
    case "introducing":
      return detail || "Connecting privately…";
    case "finding":
      return way === "words" ? "Finding the room…" : "Trying another way in…";
    case "checking":
      return way === "words" ? "Checking the PIN…" : "Checking the link…";
    case "confirming":
      return "The room is confirming you…";
    case "direct":
      return "Connecting directly…";
    case "waiting":
      return problemWords("door-absent");
    case "retrying":
      // `detail` is then the SDK's own message for the failure, which may
      // name the mechanism: the page says it in its words or not at all.
      return (
        (problem && problemWords(problem)) ||
        "That didn’t connect. Trying again…"
      );
  }
}

/** What a member sees when the room's words and PIN change. */
export const wordsNoticeWords: Record<DoorNotice, string> = {
  squatted:
    "Someone outside the room answered for its words. New words are being made.",
  rotated: "This room has new words and a new PIN.",
  closed:
    "Joining with words and a PIN is off: the member who could keep it on left.",
  absent: "Nobody in this room is keeping its words and PIN available now.",
  "link-squatted":
    "Someone else with this room’s link is answering for it. People can still join by the link; a new link brings the backup way back.",
};
