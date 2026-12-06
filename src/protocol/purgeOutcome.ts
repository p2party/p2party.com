/**
 * What a purge did, in words the settlement can actually back.
 *
 * Both purges are fail-closed settlements: every teardown step is attempted
 * before anything is thrown, so a rejection never means "nothing happened" --
 * it means "everything was attempted, some of it did not stick".
 *
 * Those are different sentences to a user, so the classification lives here,
 * in one pure module, rather than in whichever menu ran the call: the mapping
 * is testable, and the component only paints.
 */

export type PurgeTarget = "identity" | "everything";

/**
 * A message caption's vocabulary minus "pending", because a purge has no
 * in-flight caption to write: `good` settled, `bad` did not finish. The
 * semantic, not a colour.
 */
export type PurgeTone = "good" | "bad";

export interface PurgeOutcome {
  target: PurgeTarget;
  tone: PurgeTone;
  /** One line naming what happened. */
  label: string;
  /** What that means for the data, most load-bearing sentence first. */
  detail: string[];
  /** The library's own words for the steps that failed. Empty on success. */
  causes: string[];
  /** Whether running the same purge again can still change the outcome. */
  retryable: boolean;
}

export const PURGE_TITLES: Record<PurgeTarget, string> = {
  identity: "Remove account from device",
  everything: "Purge all data",
};

export const PURGE_WORKING: Record<PurgeTarget, string> = {
  identity: "Removing the account from this device…",
  everything: "Purging everything…",
};

/**
 * One line for one failed step.
 *
 * Sub-errors are not always Errors: the database worker rejects with
 * `String(error)`, a plain string, and an error copied out of a worker can
 * arrive as a plain `{ name, message }` object. So below the top level
 * `instanceof Error` is not reliable, and this reads the message wherever
 * there is one.
 */
export const describeCause = (cause: unknown): string => {
  if (typeof cause === "string" && cause.length > 0) return cause;
  if (cause instanceof Error && cause.message.length > 0) return cause.message;
  if (typeof cause === "object" && cause !== null) {
    const message = (cause as { message?: unknown }).message;
    if (typeof message === "string" && message.length > 0) return message;
  }
  return "A step failed without saying why.";
};

/** Depth is bounded because a full purge nests one AggregateError inside another. */
const MAX_CAUSE_DEPTH = 3;

/** Every step failure a rejection carries, flattened to lines. */
export const purgeCauses = (error: unknown, depth = 0): string[] => {
  const nested = (error as { errors?: unknown } | null | undefined)?.errors;
  if (Array.isArray(nested) && depth < MAX_CAUSE_DEPTH)
    return nested.flatMap((cause) => purgeCauses(cause, depth + 1));
  return [describeCause(error)];
};

/**
 * A resolved purge. Each line says what was deleted and what was not, because
 * the settlement only reports that no step threw -- "everything is gone" is a
 * guarantee nothing here verifies.
 */
const SUCCESS_DETAIL: Record<PurgeTarget, string[]> = {
  identity: [
    "The account signing key and the record of how it was made were deleted from this device.",
    "Rooms and messages were not touched.",
  ],
  everything: [
    "The account, the rooms this device kept, received files and the local database were deleted. A room open on this page was closed first.",
  ],
};

const SUCCESS_LABEL: Record<PurgeTarget, string> = {
  identity: "Account removed from this device",
  everything: "Everything purged",
};

export const purgeSucceeded = (target: PurgeTarget): PurgeOutcome => ({
  target,
  tone: "good",
  label: SUCCESS_LABEL[target],
  detail: SUCCESS_DETAIL[target],
  causes: [],
  retryable: false,
});

/**
 * A rejected purge: every step ran, and at least one did not stick. The
 * message says what may still be on the device.
 */
export const purgeFailed = (
  target: PurgeTarget,
  error: unknown,
): PurgeOutcome => {
  // The same step can fail in two rooms with the same words; say it once.
  const causes = [...new Set(purgeCauses(error))];

  return {
    target,
    tone: "bad",
    label:
      target === "identity"
        ? "Account removal did not finish"
        : "Purge did not finish",
    detail: [
      "Every step was tried, and at least one did not finish.",
      target === "identity"
        ? "The account signing key may still be in this device's storage."
        : "The account, rooms, received files or messages may still be in this device's storage.",
      "Trying again runs every step from the start.",
    ],
    causes,
    retryable: true,
  };
};
