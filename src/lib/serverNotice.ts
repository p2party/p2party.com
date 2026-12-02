/** Explicit agreement to use a named room server on this device. Earlier
 * versions recorded only that a notice was displayed. */
export const SERVER_NOTICE_KEY = "namedRoomServerConsent.v1";
const tabOnly = new Set<string>();

/** The server a browser uses until Settings names another. */
export const DEFAULT_SIGNALING_URL = "wss://signaling.p2party.com/ws";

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

export function forgetServerNotices(storage: Storage) {
  tabOnly.clear();
  storage.removeItem(SERVER_NOTICE_KEY);
  storage.removeItem("signalingServersAcknowledged");
  if (typeof window !== "undefined")
    window.dispatchEvent(new Event(SERVER_NOTICE_KEY));
}
