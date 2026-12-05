import { serviceStatus } from "./hostedBlindChat";
import {
  connectionProblemWords,
  IntroductionError,
  RoomRefusal,
  type ConnectionProblem,
} from "./inviteProblems";

/**
 * Why a room kept by its members did not open, as the page says it: words
 * the site wrote for exactly this case, or one of the connection problems.
 * Nothing a library or a server said is ever shown. The connection report
 * keeps the error's kind for whoever is asked to look into it.
 */
export function roomFailure(error: unknown): {
  /** Absent for a refusal, which says in its own words what to do. */
  problem?: ConnectionProblem;
  words: string;
} {
  if (error instanceof RoomRefusal) return { words: error.message };
  const status = serviceStatus(error);
  const problem =
    error instanceof IntroductionError
      ? error.problem
      : status === 429
        ? "full"
        : // A request that got no answer is a TypeError in every browser.
          status !== undefined || error instanceof TypeError
          ? "service"
          : "failed";
  return { problem, words: connectionProblemWords[problem] };
}

/** An error's kind, for the connection report: its class, never its text. */
export const failureKind = (error: unknown) =>
  error instanceof Error && /^[A-Za-z][A-Za-z0-9]{0,39}$/u.test(error.name)
    ? error.name
    : "Unknown";
