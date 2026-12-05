import type { InviteProblemKind } from "../protocol/roomAccess";
import published from "../content/crypto-policy.json";

export function signingAlgorithmEnabled(
  suite: string,
  allowed: Readonly<typeof published.room> = published.room,
) {
  return allowed.identity.includes(suite);
}

/** The reviewed release can retire a parameter set or a shared dependency.
 * A room's authenticated policy is immutable, including when a tab rejoins. */
export function roomCryptoEnabled(
  room: Readonly<{ wireVersion: number; authMode: string; pqMode: string }>,
  allowed: Readonly<typeof published.room> = published.room,
  requiredSigningSuite?: string,
) {
  return (
    room.wireVersion === 4 &&
    (requiredSigningSuite
      ? signingAlgorithmEnabled(requiredSigningSuite, allowed)
      : allowed.identity.length > 0) &&
    allowed.keyAgreement.includes("X25519") &&
    (room.authMode === "nopin" ||
      (room.authMode === "pin" &&
        allowed.pinAuthentication.includes("CPace"))) &&
    allowed.hybridSuites.includes(room.pqMode)
  );
}

export function namedRoomCryptoEnabled(
  room: Parameters<typeof roomCryptoEnabled>[0] & {
    version: number;
    messageSuite?: string;
  },
) {
  return (
    room.version === 2 &&
    room.messageSuite !== undefined &&
    published.namedMessageSuites.includes(room.messageSuite) &&
    room.pqMode === "hybrid-mlkem1024" &&
    roomCryptoEnabled(room)
  );
}

/**
 * What a visitor reads when a room address cannot be opened.
 *
 * A fixed set of sentences, chosen by the kind of problem. Nothing from the
 * address itself is ever shown: an invitation's fragment is whatever its
 * author typed, and an error box that repeated it put attacker-chosen text on
 * p2party.com ("Unsupported room invitation parameter: Your wallet code
 * expired. Re-enter it at …").
 */

/** Which setting an invitation and the room saved on this device disagree on. */
export type PolicyConflict = "auth" | "pq" | "version" | "cover";

export type InviteProblem =
  | { readonly kind: InviteProblemKind }
  | { readonly kind: "retired-crypto" }
  | { readonly kind: "conflict"; readonly field: PolicyConflict };

export interface InviteProblemWords {
  readonly headline: string;
  readonly nextStep: string;
  /** For whoever opens "Details"; plain words, still nothing from the link. */
  readonly detail: string;
}

const ASK_AGAIN = "Ask the person who sent it to send it again.";

const DAMAGED = "This invitation link is incomplete or damaged.";

type DamagedKind = Exclude<
  InviteProblemKind,
  "unknown-local" | "not-saved" | "outdated"
>;

const DETAIL: Record<DamagedKind, string> = {
  missing: "The part of the link after # is missing. Some apps cut it off.",
  malformed: "The part of the link after # could not be read.",
  unsupported:
    "The link asks for a room setting this version of p2party does not support.",
};

const ASK_FOR_LINK = "Ask for the invitation link.";

const CONFLICT: Record<PolicyConflict, string> = {
  auth: "The link and the saved room disagree on whether the room needs a PIN.",
  pq: "The link and the saved room name different encryption settings.",
  version: "The link and the saved room name different protocol versions.",
  cover: "The link and the saved room name different traffic schedules.",
};

export const inviteProblemWords = (
  problem: InviteProblem,
): InviteProblemWords => {
  switch (problem.kind) {
    case "outdated":
      return {
        headline: "This invitation belongs to an older room.",
        nextStep:
          "Ask the sender to create a new room and share its invitation.",
        detail:
          "This version of p2party opens rooms created with the current protocol.",
      };
    case "retired-crypto":
      return {
        headline: "This room uses cryptography that this release has retired.",
        nextStep: "Check the protocol guide for the current room settings.",
        detail:
          "Reconnecting would reuse the algorithm fixed in this room’s invitation.",
      };
    case "conflict":
      return {
        headline:
          "This invitation does not match the room saved on this device.",
        nextStep: ASK_AGAIN,
        detail: CONFLICT[problem.field],
      };
    case "unknown-local":
      return {
        headline: "This address only works on the device it was made on.",
        nextStep: ASK_FOR_LINK,
        detail:
          "A room’s address in the address bar opens it only in the browser that joined it. The invitation link opens it anywhere.",
      };
    case "not-saved":
      return {
        headline: "This room is not saved on this device.",
        nextStep: ASK_FOR_LINK,
        detail:
          "It was deleted from this browser, or it was never saved because the server could not be reached.",
      };
    default:
      return {
        headline: DAMAGED,
        nextStep: ASK_AGAIN,
        detail: DETAIL[problem.kind],
      };
  }
};

/** The whole message, as one string, for places that show only text. */
export const inviteProblemMessage = (problem: InviteProblem): string => {
  const words = inviteProblemWords(problem);
  return `${words.headline} ${words.nextStep}`;
};

/**
 * Why two browsers did not connect, each in the one sentence the visitor
 * reads. These and a RoomRefusal's own words are all a room ever shows of a
 * failure: what a library or a server said goes to the connection report.
 */
export const connectionProblemWords = {
  missing:
    "We couldn't find the other person. Check that they have the invitation open, then try again.",
  slow: "This connection is too slow for a private introduction. Try another network.",
  dropped: "The connection dropped before the room let you in.",
  service:
    "The introduction service could not be reached. Check your connection and try again.",
  failed: "The room didn’t open. Try again.",
  direct:
    "Your two networks won't let these browsers connect directly. Try again with one of you on another network.",
  "relay-busy":
    "Your two networks won't let these browsers connect directly, and the relay is busy. Try again in a minute, or with one of you on another network (for example Wi-Fi instead of mobile data).",
  "relay-unreachable":
    "This network blocks the connection entirely. Try another network.",
  full: "Private introductions are full right now.",
} as const;

export type ConnectionProblem = keyof typeof connectionProblemWords;

export class IntroductionError extends Error {
  constructor(
    readonly problem: ConnectionProblem,
    cause?: unknown,
  ) {
    super(connectionProblemWords[problem], { cause });
  }
}

/**
 * Why a room will not open, in words written for the visitor: what happened
 * and what to do about it. The room shows these as they are. Any other error
 * is shown as one of the connection problems above.
 */
export class RoomRefusal extends Error {}

/** An invitation past its time, said the same way wherever it is noticed. */
export const INVITATION_EXPIRED =
  "This invitation expired. Ask the host for a new one.";

/**
 * Problems that running the same join again can cure: the link to the room
 * dropped, the introduction ran out of time or could not reach its service,
 * or something unnamed went wrong. The room page tries these once more by
 * itself before it asks the visitor. The others need the visitor first:
 * another network, the other person, or a place to open.
 */
export const retriesJoin = (problem: ConnectionProblem | undefined) =>
  problem === "dropped" ||
  problem === "slow" ||
  problem === "service" ||
  problem === "failed";

export function discoveryProblem(scanned: number, missed: number) {
  return missed > (scanned + missed) / 5 ? "slow" : "missing";
}
