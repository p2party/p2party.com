/**
 * How many rooms this browser has saved, kept beside them in localStorage so
 * the landing page can show it without loading the SDK, its database worker
 * and IndexedDB. The room pages, which load the SDK anyway, write it whenever
 * the list may have changed: the rooms list as it reads the list, a room page
 * as it opens and once its room is saved; a purge drops it. A count written by
 * another tab arrives through the storage event.
 */
export const SAVED_ROOM_COUNT_KEY = "savedRoomCount.v2";
const sameTabListeners = new Set<() => void>();
let revision = 0;

/** The count last written, or null when none was (or storage is blocked). */
export const readSavedRoomCount = (
  storage: () => Storage = () => window.localStorage,
): number | null => {
  try {
    const value = storage().getItem(SAVED_ROOM_COUNT_KEY);
    if (value === null || !/^\d{1,9}$/u.test(value)) return null;
    return Number(value);
  } catch {
    return null;
  }
};

export const writeSavedRoomCount = (
  count: number,
  storage: () => Storage = () => window.localStorage,
): void => {
  try {
    revision++;
    storage().setItem(SAVED_ROOM_COUNT_KEY, String(count));
    for (const notify of sameTabListeners) notify();
  } catch {
    // Blocked storage: the landing page asks the SDK instead.
  }
};

/** Drop the count, so the landing page asks the SDK until a room page writes it. */
export const forgetSavedRoomCount = (
  storage: () => Storage = () => window.localStorage,
): void => {
  try {
    revision++;
    storage().removeItem(SAVED_ROOM_COUNT_KEY);
    for (const notify of sameTabListeners) notify();
  } catch {
    // Nothing was kept.
  }
};

/** Count the saved rooms through the SDK and write the count. */
export const refreshSavedRoomCount = async (
  savedRooms: () => Promise<readonly unknown[]>,
  storage?: () => Storage,
): Promise<void> => {
  try {
    const atStart = revision;
    const rooms = await savedRooms();
    if (revision === atStart) writeSavedRoomCount(rooms.length, storage);
  } catch {
    // The count stays as it was; the next room page writes it again.
  }
};

/**
 * Subscribe to the count another tab writes (the shape useSyncExternalStore
 * takes); read it again with readSavedRoomCount.
 */
export const onSavedRoomCount = (onChange: () => void) => {
  const listener = (event: StorageEvent) => {
    if (event.key === SAVED_ROOM_COUNT_KEY || event.key === null) onChange();
  };
  sameTabListeners.add(onChange);
  window.addEventListener("storage", listener);
  return () => {
    sameTabListeners.delete(onChange);
    window.removeEventListener("storage", listener);
  };
};
