/**
 * Which signaling servers this browser has been told about.
 *
 * Joining a room means the browser contacts a signaling server, which sees
 * its IP address. That is said once, where the visitor decides to make or
 * join a room, and remembered per server address: the same server does not
 * ask again, and a different server (set in Settings) does.
 *
 * Stored in localStorage as a JSON array of server addresses, the way
 * usehooks-ts stores the hook below. Nothing about any room is in it.
 */
export const SERVER_NOTICE_KEY = "signalingServersAcknowledged";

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

/** A full purge forgets that anything was ever said. */
export const forgetServerNotices = (storage: Storage): void => {
  storage.removeItem(SERVER_NOTICE_KEY);
};
