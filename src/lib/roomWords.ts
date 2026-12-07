/** Translate room protocol events into the messages shown by the site. */
import {
  problemOf,
  retryHelps,
  type ConnectionProblem,
  type RoomStepCode,
  type RoomStepReport,
  type VolunteerProblem,
} from "@p2party/rooms";

/** Every failure a room reports, in plain words. */
export const connectionProblemWords = {
  missing:
    "We couldn't find the other person. Check that they have the invitation open, then try again.",
  slow: "This connection is too slow for a private introduction. Try another network.",
  direct:
    "Your two networks won't let these browsers connect directly. Try again with one of you on another network.",
  "relay-busy":
    "Your two networks won't let these browsers connect directly, and the relay is busy. Try again in a minute, or with one of you on another network (for example Wi-Fi instead of mobile data).",
  "relay-unreachable":
    "This network blocks the connection entirely. Try another network.",
  full: "Private introductions are full right now.",
  "door-absent":
    "Nobody who can let you in is online now. This page keeps trying.",
  "door-pin": "The PIN did not match. Check the room's words and PIN.",
  "door-squatted":
    "Someone else is using these words or this link right now. It may not be the room you expect.",
  "door-unproven":
    "The room you reached could not prove who admits its members. You were not added to it.",
  "door-stale":
    "The words for this room changed, or this link is out of date. Ask a member for new ones.",
  "link-too-old": "This link is too old for this room. Ask for a new link.",
  introduction:
    "The introduction service could not be reached. This page keeps trying.",
  "introduction-ended":
    "The introduction stopped before the guest joined. The same invitation is still open.",
  link: "The connection to the room dropped. This page is reconnecting.",
  encryption:
    "This browser could not start the room's encryption. It keeps trying.",
  unsent: "A queued message could not be sent yet. This page keeps trying.",
  "seat-lost":
    "The room couldn't restore your place. Ask a member for a new invitation.",
  retired: "This tab's membership was retired.",
  expired: "This invitation expired. Ask for a new one.",
  "door-suite":
    "This room uses a method this version does not know. Update, then join again.",
  failed: "Something went wrong while connecting. Try again.",
} as const;

/** What a page may show while a room connects, in the same plain words:
 * the steps the room reports (`onStep`), and why a way in ended. */
export const roomStepWords = {
  "guest-opened": "A guest opened the link. Setting up the introduction…",
  finding: "Finding the room’s current host…",
  "free-introduction": "Waiting for a free introduction…",
  "free-introduction-retry":
    "Waiting for a free introduction. This tab will try again automatically…",
  "member-online": "Waiting for a member to come online…",
  confirming: "Secure connection ready. The room is confirming you…",
  "no-relay-free":
    "No relay is free right now. This attempt connects directly.",
  "no-relay": "No relay was offered. This attempt connects directly.",
  absent: "Nobody who can let you in is online now.",
  refused: "The PIN did not match.",
  busy: "The room is busy. Try again shortly.",
  done: "The way into the room closed.",
  interrupted: "The way into the room was interrupted.",
} as const;

/** The stages of a private introduction (`connectBlindPeer`'s
 * `onProgress`, and the `introducing` step of a join by link). */
export const introductionStageWords = {
  discovery: "Looking for the other browser. Keep both tabs open…",
  identity: "Found the other browser. Checking the invitation…",
  exchange: "Invitation verified. Exchanging connection details…",
  route: "Opening the direct connection between your browsers…",
  certificate: "Direct connection open. Checking its certificate…",
  handshake: "Certificate verified. Setting up encryption…",
} as const;

/** Every step code a room reports, worded. */
export const stepCodeWords: Record<RoomStepCode, string> = {
  ...roomStepWords,
  ...introductionStageWords,
};

// Both tables cover every code the rooms report: a code added there fails
// the type check here until it is worded.
connectionProblemWords satisfies Record<ConnectionProblem, string>;

/** What a page shows for a failure, and whether trying again can help. */
export function describeProblem(error: unknown) {
  const problem = problemOf(error);
  return {
    problem,
    message: connectionProblemWords[problem],
    retry: retryHelps(problem),
  };
}

/**
 * The words of one report of a room's progress, as 0.24.1 passed them to
 * `onStep`: the problem's words when there is one (introductions that are
 * full say when this tab tries again), else the step's, else "" (nothing
 * to show: the step in progress ended).
 */
export function reportWords(report: RoomStepReport | undefined): string {
  if (report?.problem === "full" && report.retryAt !== undefined)
    return `${connectionProblemWords.full} This tab will try again at ${new Date(report.retryAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit", timeZoneName: "short" })}.`;
  if (report?.problem) return connectionProblemWords[report.problem];
  if (report?.code) return stepCodeWords[report.code];
  return "";
}

/**
 * Why a volunteer's introduction ended, as the volunteer's own page says
 * it (src/components/VolunteerHost.tsx) and as the guest's page says it
 * (src/components/VolunteerGuest.tsx): the phrases those pages chose by
 * matching the end's text before the rooms reported codes.
 */
export const volunteerHostWords: Record<VolunteerProblem, string> = {
  unreachable:
    "One person could not reach you directly. Try another network, then create fresh invitations.",
  limit: "Your forwarding limit was reached. This introduction has stopped.",
  // 0.24.1 matched "limit" in "The peer connection reached its buffer limit."
  buffer: "Your forwarding limit was reached. This introduction has stopped.",
  expired: "This introduction has expired.",
  link: "A volunteer connection closed. Ask both people to use a fresh invitation.",
  failed:
    "A volunteer connection closed. Ask both people to use a fresh invitation.",
};
export const volunteerGuestWords: Record<VolunteerProblem, string> = {
  expired:
    "This introduction has expired. Ask the volunteer for a fresh invitation.",
  link: "Your browser lost its direct connection to the volunteer. Try another network and ask for a fresh invitation.",
  unreachable:
    "Your browser lost its direct connection to the volunteer. Try another network and ask for a fresh invitation.",
  // The limit's own text ("…was reached") matched "reach" here.
  limit:
    "Your browser lost its direct connection to the volunteer. Try another network and ask for a fresh invitation.",
  // As the buffer limit's text ("…reached its buffer limit") did.
  buffer:
    "Your browser lost its direct connection to the volunteer. Try another network and ask for a fresh invitation.",
  failed:
    "The connection closed. Make sure both people exchanged their contact codes directly and kept their tabs open.",
};
