import {
  connectionProblemWords,
  describeProblem,
  type ConnectionProblem,
} from "p2party/room";
import { RoomRefusal } from "./inviteProblems";
import type { EntryWay } from "./roomSteps";

/**
 * Every problem a room shows, in one place. The SDK words each problem
 * (connectionProblemWords); the page says some of them in its own words.
 */

/**
 * While the page is still trying. The SDK's phrases for the ways in through
 * our server name the mechanism ("door"); the page says what a person sees
 * and can do instead. Delete an entry once the SDK's own wording drops the
 * word.
 */
const plainer: Partial<Record<ConnectionProblem, string>> = {
  "door-absent":
    "Nobody who can let you in is online now. This page keeps trying.",
  "door-squatted":
    "Another browser answered for this room. It may not be the room you expect.",
  "door-unproven":
    "The room you reached could not prove who admits its members. You were not added to it.",
  "door-stale":
    "The room did not confirm that this way in is current. Ask a member for a new link or new words.",
  "door-suite":
    "This room uses a method this version does not know. Update, then join again.",
};

/**
 * Once the page has stopped trying. The SDK's phrases for the problems it
 * retries say the page keeps trying; at the end it has stopped, so these
 * say what to do instead. A mistyped PIN finds no room and ends as
 * "door-absent", so the words say to check it.
 */
const afterTrying: Partial<
  Record<ConnectionProblem, string | Record<EntryWay, string>>
> = {
  "door-absent": {
    words: "Nobody let you in. Check the words and PIN, then try again.",
    link: "Nobody let you in. Check that someone in the room has it open, then try again.",
  },
  introduction:
    "The introduction service could not be reached. Check your connection, then try again.",
  link: "The connection to the room dropped. Check your connection, then try again.",
  encryption:
    "This browser could not start the room's encryption. Try again, or use another browser.",
  unsent:
    "A queued message could not be sent. Check your connection, then try again.",
};

/** A problem while the page is still trying, in the page's words. */
export const problemWords = (problem: ConnectionProblem): string =>
  plainer[problem] ?? connectionProblemWords[problem];

/** A problem once the page has stopped trying, in the page's words. */
export function endWords(problem: ConnectionProblem, way?: EntryWay): string {
  const words = afterTrying[problem];
  if (typeof words === "string") return words;
  return words?.[way ?? "link"] ?? problemWords(problem);
}

/**
 * A failure the page reports while it carries on, such as a guest's
 * introduction that stopped while the room stays open.
 */
export function roomProblem(error: unknown): {
  problem?: ConnectionProblem;
  words: string;
} {
  if (error instanceof RoomRefusal) return { words: error.message };
  const { problem } = describeProblem(error);
  return { problem, words: problemWords(problem) };
}

/**
 * An attempt that has ended, in the page's words, and whether trying again
 * can help. `way` is how the visitor was coming in.
 */
export function roomFailure(
  error: unknown,
  way?: EntryWay,
): {
  problem?: ConnectionProblem;
  words: string;
  retry: boolean;
} {
  if (error instanceof RoomRefusal)
    return { words: error.message, retry: false };
  const { problem, retry } = describeProblem(error);
  return { problem, words: endWords(problem, way), retry };
}
