import type { PrivateOptions } from "@p2party/rooms";

/** A new room's options: this browser's preferences, then the overrides. */
export function roomConfiguration(
  discovery: PrivateOptions["discovery"],
  overrides: Partial<Omit<PrivateOptions, "discovery" | "directOnly">> = {},
): PrivateOptions {
  return {
    discovery,
    directOnly: true,
    lookup: true,
    inviterOnly: inviterOnlyPreference(),
    recovery: discovery === "blind" ? "blind" : "peers",
    ...overrides,
  };
}
const key = "p2party.room-connection.v1";
let tabPreference: boolean | undefined;
const topologyKey = "p2party.private-group.connections.v1";
let tabInviterOnly: boolean | undefined;
const lookupKey = "p2party.private-group.lookup.v1";
let tabLookup: boolean | undefined;
/** Settings' one address-lookup switch. On unless this browser turned it off. */
export function addressLookupPreference() {
  try {
    return (
      tabLookup ??
      !(
        typeof localStorage !== "undefined" &&
        localStorage.getItem(lookupKey) === "off"
      )
    );
  } catch {
    return tabLookup ?? true;
  }
}
const fastReloadKey = "p2party.private-group.fast-reload.v1";
let tabFastReload: boolean | undefined;
export function fastReloadPreference() {
  if (tabFastReload !== undefined) return tabFastReload;
  try {
    return (
      typeof window !== "undefined" &&
      window.localStorage.getItem(fastReloadKey) !== "off"
    );
  } catch {
    // When the saved choice cannot be read, use the blind introduction first.
    return false;
  }
}
export function selectFastReload(on: boolean) {
  tabFastReload = on;
  try {
    localStorage.setItem(fastReloadKey, on ? "on" : "off");
  } catch {
    // The current tab still records the choice.
  }
  window.dispatchEvent(new Event(key));
}
const mediaKey = "p2party.private-group.adaptive-media.v1";
let tabMedia: boolean | undefined;
export function adaptiveMediaPreference() {
  try {
    return (
      tabMedia ??
      (typeof localStorage === "undefined" ||
        localStorage.getItem(mediaKey) !== "off")
    );
  } catch {
    return tabMedia ?? true;
  }
}
export function selectAdaptiveMedia(on: boolean) {
  tabMedia = on;
  try {
    localStorage.setItem(mediaKey, on ? "on" : "off");
  } catch {
    /* The tab retains the choice. */
  }
  window.dispatchEvent(new Event(key));
}
const offlineTextKey = "p2party.private-group.offline-text.v1";
const volunteerTextKey = "p2party.private-group.volunteer-text.v1";
const tabText = new Map<string, boolean>();

function textChoice(name: string, initial: boolean) {
  const choice = tabText.get(name);
  if (choice !== undefined) return choice;
  try {
    const saved = localStorage.getItem(name);
    return saved === null ? initial : saved === "on";
  } catch {
    return initial;
  }
}
function saveTextChoice(name: string, on: boolean) {
  try {
    localStorage.setItem(name, on ? "on" : "off");
    tabText.delete(name);
  } catch {
    tabText.set(name, on);
  }
}

/** Read when opening a hosted room. Relaying other members' copies is opt-in. */
export const offlineTextPreference = () => textChoice(offlineTextKey, true);
export const volunteerTextPreference = () =>
  offlineTextPreference() && textChoice(volunteerTextKey, false);

export function selectOfflineText(on: boolean) {
  if (!on) saveTextChoice(volunteerTextKey, false);
  saveTextChoice(offlineTextKey, on);
  window.dispatchEvent(new Event(key));
}
export function selectVolunteerText(on: boolean) {
  saveTextChoice(volunteerTextKey, on && offlineTextPreference());
  window.dispatchEvent(new Event(key));
}

const recoveryKey = "p2party.private-group.recovery.v1";
let tabRecovery: boolean | undefined;
/** Settings' default for new rooms: reconnect through the introduction servers. */
export function recoveryPreference() {
  try {
    return (
      tabRecovery ??
      !(
        typeof localStorage !== "undefined" &&
        localStorage.getItem(recoveryKey) === "off"
      )
    );
  } catch {
    return tabRecovery ?? true;
  }
}
export function selectRecovery(on: boolean) {
  tabRecovery = on;
  try {
    localStorage.setItem(recoveryKey, on ? "on" : "off");
  } catch {
    /* The tab keeps its preference. */
  }
  window.dispatchEvent(new Event(key));
}
export function selectAddressLookup(on: boolean) {
  tabLookup = on;
  try {
    localStorage.setItem(lookupKey, on ? "on" : "off");
  } catch {
    /* The tab keeps its preference. */
  }
  window.dispatchEvent(new Event(key));
}
export function inviterOnlyPreference() {
  try {
    return (
      tabInviterOnly ??
      (typeof localStorage !== "undefined" &&
        localStorage.getItem(topologyKey) === "inviter")
    );
  } catch {
    return tabInviterOnly ?? false;
  }
}
export function selectInviterOnly(only: boolean) {
  tabInviterOnly = only;
  try {
    localStorage.setItem(topologyKey, only ? "inviter" : "group");
  } catch {
    /* The tab keeps its preference. */
  }
  window.dispatchEvent(new Event(key));
}
export function requiresDirectConsent(): boolean {
  try {
    return tabPreference ?? localStorage.getItem(key) === "relay";
  } catch {
    return tabPreference ?? true;
  }
}
export function allowDirectConnections() {
  tabPreference = false;
  try {
    localStorage.setItem(key, "auto");
  } catch {
    /* Permission lasts for this tab when storage is unavailable. */
  }
  window.dispatchEvent(new Event(key));
}

export function onRoomConnection(listener: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key === offlineTextKey || event.key === volunteerTextKey) {
      tabText.delete(event.key);
      listener();
      return;
    }
    if (event.key === null) tabText.clear();
    if (
      event.key === key ||
      event.key === topologyKey ||
      event.key === lookupKey ||
      event.key === recoveryKey ||
      event.key === fastReloadKey ||
      event.key === mediaKey ||
      event.key === null
    ) {
      tabPreference = undefined;
      tabInviterOnly = undefined;
      tabLookup = undefined;
      tabRecovery = undefined;
      tabFastReload = undefined;
      tabMedia = undefined;
      listener();
    }
  };
  window.addEventListener(key, listener);
  window.addEventListener("storage", storage);
  return () => {
    window.removeEventListener(key, listener);
    window.removeEventListener("storage", storage);
  };
}
