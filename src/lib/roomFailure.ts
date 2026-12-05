import {
  connectionProblemWords,
  describeProblem,
  type ConnectionProblem,
} from "p2party/room";
import { RoomRefusal } from "./inviteProblems";

/**
 * The SDK words every problem (connectionProblemWords). Its phrases for the
 * ways in through our server name the mechanism ("door"); the page says what
 * a person sees and can do instead. Delete an entry once the SDK's own
 * wording drops the word.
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

/** A problem in the page's words. */
export const problemWords = (problem: ConnectionProblem): string =>
  plainer[problem] ?? connectionProblemWords[problem];

/** A failed start, in the page's words, and whether trying again can help. */
export function roomFailure(error: unknown): {
  problem?: ConnectionProblem;
  words: string;
  retry: boolean;
} {
  if (error instanceof RoomRefusal)
    return { words: error.message, retry: false };
  const { problem, message, retry } = describeProblem(error);
  return { problem, words: (problem && plainer[problem]) ?? message, retry };
}
