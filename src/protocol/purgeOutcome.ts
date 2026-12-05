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
 * in-flight caption to write: `good` settled, `warn` deleted locally with the
 * server left unaware, `bad` did not finish. The semantic, not a colour.
 */
export type PurgeTone = "good" | "warn" | "bad";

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
 * Sub-errors are not Errors. The database worker rejects with `String(error)`,
 * a plain string, and RTK Query flattens anything a queryFn throws through
 * miniSerializeError into `{ name, message, stack, code }` -- so below the top
 * level neither `instanceof Error` nor a nested `errors` array is reliable, and
 * this reads the only field all three shapes agree on.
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
    "The account signing key, the X25519 key it signs and the record of how it was derived were deleted from this device, and signaling is disconnected.",
    "Local rooms, messages and your address book were not touched. Nothing reconnects on its own: open the room again to come back.",
  ],
  everything: [
    "The account keys, every room, every message and the local database were deleted, and signaling is disconnected.",
  ],
};

const SUCCESS_LABEL: Record<PurgeTarget, string> = {
  identity: "Account removed from this device",
  everything: "Everything purged",
};

/** Older vendored SDKs resolve without a membership receipt. */
export interface MembershipReceipt {
  unacknowledgedRoomIds: readonly string[];
  roomInventoryComplete: boolean;
}

const remoteDetails = (receipt?: MembershipReceipt): string[] => {
  if (!receipt)
    return [
      "The SDK did not report server acknowledgements. Some room memberships may remain on the signaling server.",
    ];
  const details: string[] = [];
  if (receipt.unacknowledgedRoomIds.length)
    details.push(
      "The server may still list this account in rooms " +
        receipt.unacknowledgedRoomIds.join(", ") +
        ".",
    );
  if (!receipt.roomInventoryComplete)
    details.push(
      "The saved-room list could not be fully checked. Additional memberships may remain on the signaling server.",
    );
  if (!details.length)
    details.push(
      "The server acknowledged every requested leave for the rooms known to this device.",
    );
  return details;
};

export const purgeSucceeded = (
  target: PurgeTarget,
  receipt?: MembershipReceipt,
): PurgeOutcome => {
  const partial =
    receipt !== undefined &&
    (receipt.unacknowledgedRoomIds.length > 0 ||
      !receipt.roomInventoryComplete);
  return {
    target,
    tone: partial ? "warn" : "good",
    label: partial
      ? "Purged on this device. Some room leaves are unconfirmed."
      : SUCCESS_LABEL[target],
    detail: [...SUCCESS_DETAIL[target], ...remoteDetails(receipt)],
    causes: [],
    retryable: false,
  };
};

/**
 * A rejected purge.
 *
 * The dangerous case is the identity one: the identity is reset and signaling
 * disconnected before the durable deletions are awaited, so on failure the app
 * already renders as identity-free while the key may still be on disk. The
 * message therefore has to contradict the screen.
 */
export const purgeFailed = (
  target: PurgeTarget,
  error: unknown,
  receipt?: MembershipReceipt,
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
      "This app has already dropped the account and disconnected signaling, so the screen looks purged.",
      target === "identity"
        ? "That is not the same as deleted: at least one step failed, so the account signing key may still be in this device's storage."
        : "That is not the same as deleted: at least one step failed, so the account signing key, rooms or messages may still be in this device's storage.",
      "Trying again re-runs every step from the start.",
      ...remoteDetails(receipt),
    ],
    causes,
    retryable: true,
  };
};
