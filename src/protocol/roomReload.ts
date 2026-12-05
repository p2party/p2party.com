import { LOCAL_ROOM_ID, tagForLocalRoomId } from "./roomUiStorage";

export const ROOM_RELOAD_MINUTES = 15;
/** How long a tab can come back to its room as the identity it had. */
export const ROOM_RELOAD_MS = ROOM_RELOAD_MINUTES * 60_000;
const storageKey = "p2party.roomReload.v1";

type Entry = { id: string; expires: number; credential: string };
type Restored = { tag: string; expires: number; pin: Uint8Array };

export const roomReloadDeadline = () => Date.now() + ROOM_RELOAD_MS;
export const freshRoomReload = (expires: number) =>
  Number.isSafeInteger(expires) &&
  expires > Date.now() &&
  expires <= roomReloadDeadline();

function localAddress() {
  if (
    !/^\/r\/?$/u.test(location.pathname) ||
    !location.hash.startsWith("#local.")
  )
    return;
  const id = location.hash.slice("#local.".length);
  if (!LOCAL_ROOM_ID.test(id)) return;
  const tag = tagForLocalRoomId(localStorage, id);
  if (tag) return { id, tag };
}

// Both APIs expose the navigation kind without reading the original invite URL.
export function isDocumentReload() {
  const kind = window.navigation?.activation?.navigationType;
  if (kind) return kind === "reload";
  return performance.navigation?.type === 1;
}

/** A visit to any other address consumes an abandoned handoff too. */
export function discardUnrelatedRoomReload() {
  try {
    if (!isDocumentReload() || !localAddress())
      sessionStorage.removeItem(storageKey);
  } catch {
    // Private browsing can disable tab storage.
  }
}

/** Only pagehide writes this. The next document consumes it even on rejection. */
export function takeRoomReload(): Restored | undefined {
  try {
    const stored = sessionStorage.getItem(storageKey);
    if (!stored) return;
    sessionStorage.removeItem(storageKey);
    if (!isDocumentReload() || stored.length > 256) return;
    const here = localAddress();
    const entry = JSON.parse(stored) as Entry | null;
    if (
      !here ||
      entry?.id !== here.id ||
      !freshRoomReload(entry.expires) ||
      typeof entry.credential !== "string" ||
      !/^[A-Za-z0-9+/]{43}=$/u.test(entry.credential)
    )
      return;
    const pin = Uint8Array.from(atob(entry.credential), (c) => c.charCodeAt(0));
    return { tag: here.tag, expires: entry.expires, pin };
  } catch {
    // A disabled store or an interrupted write falls back to the normal PIN prompt.
    return;
  }
}

export function saveRoomReload(tag: string, pin: Uint8Array, expires: number) {
  try {
    const here = localAddress();
    if (here?.tag !== tag || pin.length !== 32 || !freshRoomReload(expires))
      return;
    const entry: Entry = {
      id: here.id,
      expires,
      credential: btoa(String.fromCharCode(...pin)),
    };
    sessionStorage.setItem(storageKey, JSON.stringify(entry));
  } catch {
    // The normal in-memory room works even when the browser refuses storage.
  }
}
