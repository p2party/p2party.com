import { connectionProblemWords, roomStepWords } from "./roomWords";
import {
  type ConnectionProblem,
  type DoorNotice,
  type LinkStep,
} from "@p2party/rooms";

/**
 * What the room page's progress line says while someone comes in, by link or
 * by words and a PIN, and what the room says when its words change. The SDK
 * words the steps in one table (roomStepWords) and passes its words with a
 * step as `detail`; the page shows them as they are, and words only what the
 * SDK leaves to it.
 */

/** How this browser is coming in. */
export type EntryWay = "link" | "words";

/** A step of an entry, in the SDK's words where it has them. */
export function stepWords(
  way: EntryWay,
  // "direct": the attempt runs without a relay.
  step: LinkStep | "direct",
  detail?: string,
  problem?: ConnectionProblem,
): string {
  if (detail) return detail;
  switch (step) {
    case "finding":
      return roomStepWords.finding;
    case "confirming":
      return roomStepWords.confirming;
    case "waiting":
      return roomStepWords.absent;
    case "direct":
      return roomStepWords["no-relay"];
    case "retrying":
      return problem
        ? connectionProblemWords[problem]
        : "That didn’t connect. Trying again…";
    // The SDK has no words for these.
    case "introducing":
      return "Connecting privately…";
    case "checking":
      return way === "words" ? "Checking the PIN…" : "Checking the link…";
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
