import { isRollingDigest } from "./rollingGroupProtocol";
import { LOOKUP_DIRECTORY_KEY } from "./privateGroupInviteRoute";
/** Explicit agreement to use a named room server on this device. Earlier
 * versions recorded only that a notice was displayed. */
export const SERVER_NOTICE_KEY = "namedRoomServerConsent.v2";

const tabOnly = new Set<string>();
const joinedPrefix = "p2party.memberInvitation.v1.";
const resetKey = "p2party.memberInvitationReset.v1";
const tabInvitations = new Map<string, string>();
let tabGeneration: string | null = null;

export function currentInvitationGeneration(): string | null {
  try {
    return window.localStorage.getItem(resetKey) ?? tabGeneration;
  } catch {
    return tabGeneration;
  }
}

function ensureInvitationGeneration(): string {
  const existing = currentInvitationGeneration();
  if (existing) return existing;
  const generation = crypto.randomUUID();
  try {
    window.localStorage.setItem(resetKey, generation);
  } catch {
    tabGeneration = generation;
  }
  return generation;
}

export async function startInvitationGeneration(): Promise<string> {
  const existing = currentInvitationGeneration();
  if (existing) return existing;
  // Two first admissions on this origin must share a revocable generation.
  try {
    if (window.navigator?.locks)
      return await window.navigator.locks.request(
        resetKey,
        ensureInvitationGeneration,
      );
  } catch {
    // Sandboxed or private documents may deny the lock or durable storage.
  }
  return ensureInvitationGeneration();
}

export async function invitationDigest(binding: string) {
  // The canonical invitation contains bearer secrets. Only its digest is stored.
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-512", new TextEncoder().encode(binding)),
  );
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

export function invitationConsent(digest?: string, claimedAnchor?: string) {
  const prefix = joinedPrefix + currentInvitationGeneration() + ".";
  const key = prefix + digest;
  const anchorMatches = (stored?: string | null) =>
    !!stored &&
    isRollingDigest(stored) &&
    (!claimedAnchor || claimedAnchor === stored);
  if (digest && anchorMatches(tabInvitations.get(key))) return "accepted";
  let hasHistory = false;
  for (const [k, anchor] of tabInvitations) {
    if (!k.startsWith(prefix)) continue;
    if (claimedAnchor && anchor === claimedAnchor) return "other invitation";
    hasHistory = true;
  }
  try {
    const storage = window.localStorage;
    if (digest && anchorMatches(storage.getItem(key))) return "accepted";
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (!k?.startsWith(prefix)) continue;
      const anchor = storage.getItem(k);
      if (!anchor || !isRollingDigest(anchor)) continue;
      if (claimedAnchor && anchor === claimedAnchor) return "other invitation";
      hasHistory = true;
    }
  } catch {
    /* Tab-only grants are still available when storage is blocked. */
  }
  if (!hasHistory) return "no history";
  return claimedAnchor ? "new room" : "other invitation";
}

/** Called only after checking this guest's own membership against the invitation. */
export function rememberJoinedInvitation(
  digest: string,
  anchor: string,
  generation: string,
) {
  if (
    generation !== currentInvitationGeneration() ||
    !/^[0-9a-f]{128}$/.test(digest) ||
    !isRollingDigest(anchor)
  )
    return;
  // A grant written concurrently with a purge stays in the revoked generation.
  const key = joinedPrefix + generation + "." + digest;
  try {
    window.localStorage.setItem(key, anchor);
  } catch {
    tabInvitations.set(key, anchor);
  }
  window.dispatchEvent(new Event(SERVER_NOTICE_KEY));
}

export function forgetJoinedInvitations(getStorage: () => Storage) {
  tabGeneration = null;
  tabInvitations.clear();
  const storage = getStorage();
  storage.removeItem(resetKey);
  for (let i = storage.length - 1; i >= 0; i--) {
    const key = storage.key(i);
    if (key?.startsWith(joinedPrefix)) storage.removeItem(key);
  }
  if (typeof window !== "undefined")
    window.dispatchEvent(new Event(SERVER_NOTICE_KEY));
}

export { DEFAULT_SIGNALING_URL } from "./roomConnection";

/** Where Settings keeps the server this browser uses (usehooks-ts JSON). */
export const SIGNALING_SERVER_KEY = "signalingServerUrl";

/** One spelling per server, so " WSS://Host/ws" and "wss://host/ws" match. */
export const canonicalServer = (serverUrl: string): string => {
  const trimmed = serverUrl.trim();
  try {
    return new URL(trimmed).href;
  } catch {
    return trimmed;
  }
};

/** The host a visitor recognises, or the address as typed if it is not one. */
export const serverHost = (serverUrl: string): string => {
  try {
    return new URL(serverUrl.trim()).host || serverUrl.trim();
  } catch {
    return serverUrl.trim();
  }
};

/** Whatever storage held, as a list of addresses. */
export const acknowledgedServers = (stored: unknown): string[] =>
  Array.isArray(stored)
    ? stored.filter((entry): entry is string => typeof entry === "string")
    : [];

export const isServerAcknowledged = (
  acknowledged: readonly string[],
  serverUrl: string,
): boolean => acknowledged.includes(canonicalServer(serverUrl));

export const withServerAcknowledged = (
  acknowledged: readonly string[],
  serverUrl: string,
): string[] =>
  isServerAcknowledged(acknowledged, serverUrl)
    ? [...acknowledged]
    : [...acknowledged, canonicalServer(serverUrl)];

function storedApprovals(): string[] {
  try {
    return acknowledgedServers(
      JSON.parse(window.localStorage.getItem(SERVER_NOTICE_KEY) ?? "[]"),
    );
  } catch {
    return [];
  }
}

export function hasServerConsent(serverUrl: string) {
  return (
    tabOnly.has(canonicalServer(serverUrl)) ||
    isServerAcknowledged(storedApprovals(), serverUrl)
  );
}

export function acceptServerTerms(serverUrl: string) {
  try {
    window.localStorage.setItem(
      SERVER_NOTICE_KEY,
      JSON.stringify(withServerAcknowledged(storedApprovals(), serverUrl)),
    );
  } catch {
    tabOnly.add(canonicalServer(serverUrl));
  }
  window.dispatchEvent(new Event(SERVER_NOTICE_KEY));
}

export function forgetServerNotices(getStorage: () => Storage) {
  tabOnly.clear();
  forgetJoinedInvitations(getStorage);
  const storage = getStorage();
  storage.removeItem(SERVER_NOTICE_KEY);
  storage.removeItem("namedRoomServerConsent.v1");
  storage.removeItem(LOOKUP_DIRECTORY_KEY);
  storage.removeItem("signalingServersAcknowledged");
  if (typeof window !== "undefined")
    window.dispatchEvent(new Event(SERVER_NOTICE_KEY));
}
