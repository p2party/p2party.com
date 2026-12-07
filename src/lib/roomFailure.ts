import { connectionProblemWords, describeProblem } from "./roomWords";
import { type ConnectionProblem } from "@p2party/rooms";
import { RoomRefusal } from "./inviteProblems";
import type { EntryWay } from "./roomSteps";

/**
 * Every problem a room shows. The SDK words each one, plainly, in one table
 * (connectionProblemWords), and the page shows it as it is. The page adds
 * only what the SDK has no words for: the end. The SDK's phrases for the
 * problems it retries say the page keeps trying; once the page has stopped,
 * these say what to do instead. A mistyped PIN finds no room and ends as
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

/** A problem once the page has stopped trying, in the page's words. */
export function endWords(problem: ConnectionProblem, way?: EntryWay): string {
  const words = afterTrying[problem];
  if (typeof words === "string") return words;
  return words?.[way ?? "link"] ?? connectionProblemWords[problem];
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
  return { problem, words: connectionProblemWords[problem] };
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
