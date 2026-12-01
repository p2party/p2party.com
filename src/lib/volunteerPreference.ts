// Only consent is stored. Each introduction belongs to the tab that starts it.
const storageKey = "p2party.volunteer-introductions.v1";
let memoryPreference: boolean | undefined;

export function volunteeringAllowed(): boolean {
  if (memoryPreference !== undefined) return memoryPreference;
  try {
    return window.localStorage.getItem(storageKey) === "on";
  } catch {
    return false;
  }
}

export function setVolunteeringAllowed(allowed: boolean) {
  memoryPreference = allowed;
  try {
    if (allowed) window.localStorage.setItem(storageKey, "on");
    else window.localStorage.removeItem(storageKey);
  } catch {
    // The control still works in this tab when browser storage is unavailable.
  }
  window.dispatchEvent(new Event(storageKey));
}

export function subscribeToVolunteering(notify: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (event.key === storageKey || event.key === null) {
      memoryPreference = undefined;
      notify();
    }
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(storageKey, notify);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(storageKey, notify);
  };
}
