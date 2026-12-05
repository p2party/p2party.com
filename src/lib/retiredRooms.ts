/**
 * What words-and-PIN rooms left in this browser's storage. Those rooms are
 * retired and nothing reads these keys any more, so the app entry removes
 * them on every route, before anything renders. The rooms' own records stay
 * in the SDK's database until Purge All Data.
 *
 * This module imports nothing: the entry carries it on every page.
 */

/** Per-room keys: the join dialog's flags, names, and delivery receipts. */
const RETIRED_PREFIXES = [
  "alertIsOpenInRoom",
  "pressedCancelButtonInRoom",
  "p2party.room-name.",
  "p2party.shared-room-name.",
  "unconfirmedDelivery:",
] as const;

/** Saved-room addresses and count, and the rooms' own settings. */
const RETIRED_KEYS: ReadonlySet<string> = new Set([
  "roomAddresses",
  "savedRoomCount.v2",
  "signalingServerUrl",
  "stunServerUrls",
  "percentageFilledChunk",
  "chunksToSplitMessage",
]);

/** A tab's PIN, kept across a reload. */
const RETIRED_TAB_KEY = "p2party.roomReload.v1";

const isRetiredRoomKey = (key: string): boolean =>
  RETIRED_KEYS.has(key) ||
  RETIRED_PREFIXES.some((prefix) => key.startsWith(prefix));

/**
 * Remove every retired key. It takes getters because reading
 * `window.localStorage` itself throws where the browser refuses storage to the
 * page, and it never throws: such a page has nothing stored to remove.
 */
export function forgetRetiredRooms(
  local: () => Storage,
  tab: () => Storage,
): void {
  try {
    const storage = local();
    const keys: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key !== null && isRetiredRoomKey(key)) keys.push(key);
    }
    for (const key of keys) storage.removeItem(key);
  } catch {
    // Storage is unavailable to this page.
  }
  try {
    tab().removeItem(RETIRED_TAB_KEY);
  } catch {
    // Private browsing can disable tab storage.
  }
}
