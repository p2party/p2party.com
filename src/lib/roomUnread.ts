import { useSyncExternalStore } from "react";

// Each tab owns one live transcript. Only local row numbers and a count
// are needed to draw the unread boundary, including while browsing the site.
type Unread = { first: number; count: number };
let unread: Unread | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export const roomUnread = () => unread;
export const useRoomUnread = () =>
  useSyncExternalStore(subscribe, roomUnread, () => null);

let atLatest: (() => boolean) | undefined;
export function watchTranscript(readingLatest: () => boolean) {
  atLatest = readingLatest;
  return () => {
    if (atLatest === readingLatest) atLatest = undefined;
  };
}
export const roomFocused = () =>
  !!atLatest && !document.hidden && document.hasFocus();

export function pageTitle(title: string) {
  document.title = unread ? "(" + unread.count + ") " + title : title;
}

function update(next: Unread | null) {
  const prefix = unread ? "(" + unread.count + ") " : "";
  const title = document.title;
  unread = next;
  pageTitle(title.startsWith(prefix) ? title.slice(prefix.length) : title);
  for (const listener of listeners) listener();
}

export function markRoomRead() {
  if (!unread) return;
  update(null);
  try {
    navigator.serviceWorker?.controller?.postMessage({
      type: "p2party-room-read",
    });
  } catch {
    // A worker update must not block clearing this tab's unread count.
  }
}

/** Rebuild the boundary from the restored local transcript without
 * triggering a second system notification for the same messages. */
export function restoreRoomUnread(
  first: number | undefined,
  messages: readonly { id: number; mine: boolean; attachment?: unknown }[],
) {
  if (!first || !Number.isSafeInteger(first) || first < 1) return;
  // A failed save can leave a gap. Jump to the first surviving unread text,
  // even when earlier attachments haven't loaded yet.
  let restored: Unread | undefined;
  for (const { id, mine, attachment } of messages) {
    if (id < first || mine || attachment) continue;
    restored ??= { first: id, count: 0 };
    restored.count++;
  }
  if (restored) update(restored);
}

/** Skip a text already visible at the live edge. Once there's a boundary
 * keep the batch together until the reader acknowledges it or replies. */
export function receiveRoomText(id: number, live: boolean) {
  if (live && !unread && roomFocused() && atLatest?.()) return;
  update({ first: unread?.first ?? id, count: (unread?.count ?? 0) + 1 });
}
