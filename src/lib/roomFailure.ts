import { describeProblem, type ConnectionProblem } from "p2party/room";
import { RoomRefusal } from "./inviteProblems";

/**
 * Why a room did not open, as the page says it: a refusal in words the site
 * wrote for exactly that case, or the SDK's wording for its problem code.
 * Nothing a library or a server said is ever shown.
 */
export function roomFailure(error: unknown): {
  /** Absent for a refusal, which says in its own words what to do. */
  problem?: ConnectionProblem;
  words: string;
  /** Running the same entry again can help. */
  retry: boolean;
} {
  if (error instanceof RoomRefusal)
    return { words: error.message, retry: false };
  const { problem, message, retry } = describeProblem(error);
  return { problem, words: message, retry };
}
