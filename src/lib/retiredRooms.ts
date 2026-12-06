/**
 * What words-and-PIN rooms left in this browser's storage. Those rooms are
 * retired and nothing reads these keys any more, so the app entry removes
 * them on every route, before anything renders. The rooms' own records stay
 * in the SDK's database until Purge All Data. A browser that had saved such
 * rooms keeps one mark that it did, until the Rooms page has said they are
 * retired.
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

/** The saved rooms' addresses and their count. */
const SAVED_ROOMS = "roomAddresses";
const SAVED_ROOM_COUNT = "savedRoomCount.v2";

/** Saved rooms, the rooms' own settings, and the agreements to their
 * servers, under the names those rooms gave them. */
const RETIRED_KEYS: ReadonlySet<string> = new Set([
  SAVED_ROOMS,
  SAVED_ROOM_COUNT,
  "signalingServerUrl",
  "stunServerUrls",
  "percentageFilledChunk",
  "chunksToSplitMessage",
  "namedRoomServerConsent.v1",
  "namedRoomServerConsent.v2",
  "signalingServersAcknowledged",
]);

/** A tab's PIN, kept across a reload. */
const RETIRED_TAB_KEY = "p2party.roomReload.v1";

/** Set while the Rooms page has yet to say that saved rooms are retired; the
 * page's event when it has. */
export const RETIRED_SAVED_ROOMS = "p2party.retiredSavedRooms.v1";

const isRetiredRoomKey = (key: string): boolean =>
  RETIRED_KEYS.has(key) ||
  RETIRED_PREFIXES.some((prefix) => key.startsWith(prefix));

/** Whether the retired rooms' storage lists a saved room. */
function heldSavedRooms(storage: Storage): boolean {
  if (Number(storage.getItem(SAVED_ROOM_COUNT)) > 0) return true;
  try {
    const addresses: unknown = JSON.parse(storage.getItem(SAVED_ROOMS) ?? "{}");
    return (
      !!addresses &&
      typeof addresses === "object" &&
      Object.keys(addresses).length > 0
    );
  } catch {
    return false;
  }
}

/**
 * Remove every retired key, and mark that saved rooms were among them. It
 * takes getters because reading `window.localStorage` itself throws where
 * the browser refuses storage to the page, and it never throws: such a page
 * has nothing stored to remove.
 */
export function forgetRetiredRooms(
  local: () => Storage,
  tab: () => Storage,
): void {
  try {
    const storage = local();
    const saved = heldSavedRooms(storage);
    const keys: string[] = [];
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key !== null && isRetiredRoomKey(key)) keys.push(key);
    }
    for (const key of keys) storage.removeItem(key);
    if (saved) storage.setItem(RETIRED_SAVED_ROOMS, "1");
  } catch {
    // Storage is unavailable to this page.
  }
  try {
    tab().removeItem(RETIRED_TAB_KEY);
  } catch {
    // Private browsing can disable tab storage.
  }
}

/** This browser had saved rooms of the retired kind, and has not been told. */
export function retiredSavedRooms(local: () => Storage): boolean {
  try {
    return local().getItem(RETIRED_SAVED_ROOMS) !== null;
  } catch {
    return false;
  }
}

/** The visitor has read that their saved rooms are retired. */
export function dismissRetiredSavedRooms(local: () => Storage): void {
  try {
    local().removeItem(RETIRED_SAVED_ROOMS);
  } catch {
    // Storage is unavailable to this page.
  }
  if (typeof window !== "undefined")
    window.dispatchEvent(new Event(RETIRED_SAVED_ROOMS));
}
