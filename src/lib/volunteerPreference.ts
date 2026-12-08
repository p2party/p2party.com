// Separate, local opt-ins for introduction forwarding and room-file seeding.
function preference(storageKey: string) {
  let memoryPreference: boolean | undefined;

  function volunteeringAllowed(): boolean {
    if (memoryPreference !== undefined) return memoryPreference;
    try {
      return window.localStorage.getItem(storageKey) === "on";
    } catch {
      return false;
    }
  }

  function setVolunteeringAllowed(allowed: boolean) {
    memoryPreference = allowed;
    try {
      if (allowed) window.localStorage.setItem(storageKey, "on");
      else window.localStorage.removeItem(storageKey);
    } catch {
      // The control still works in this tab when browser storage is unavailable.
    }
    window.dispatchEvent(new Event(storageKey));
  }

  function subscribeToVolunteering(notify: () => void) {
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
  return {
    read: volunteeringAllowed,
    set: setVolunteeringAllowed,
    subscribe: subscribeToVolunteering,
  };
}
const introductions = preference("p2party.volunteer-introductions.v1");
export const {
  read: volunteeringAllowed,
  set: setVolunteeringAllowed,
  subscribe: subscribeToVolunteering,
} = introductions;
export const roomFileVolunteering = preference(
  "p2party.volunteer-room-files.v1",
);
