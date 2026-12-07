import { RETIRED_HANDOFF_KEYS } from "@p2party/rooms";

/**
 * Remove the reload handoffs earlier releases left in this tab's storage.
 * True when there was one: the page was reloaded out of a room of an
 * earlier release, which this release cannot restore. It never throws.
 */
export function forgetRetiredHandoffs(
  storage: () => Storage = () => sessionStorage,
): boolean {
  let found = false;
  try {
    const tab = storage();
    for (const key of RETIRED_HANDOFF_KEYS)
      if (tab.getItem(key) !== null) {
        found = true;
        tab.removeItem(key);
      }
  } catch {
    // Private browsing can refuse the page its tab storage.
  }
  return found;
}
