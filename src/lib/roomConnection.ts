import {
  beginConnectionTimeline,
  connectionAttempt,
  openConnectionInvitation,
} from "./connectionTimeline";
import type { OperatorService } from "./introductionOperators";

/** The server a browser uses until Settings names another. */
export const DEFAULT_SIGNALING_URL = "wss://signaling.p2party.com/ws";
export { DEFAULT_STUN_URLS } from "./introductionLookup";

// The create dialog can join before navigation resolves its local /r alias.
// Keep that one attempt across the handoff. The report receives no room key.
let observedNamedRoom: { url?: string; signal: AbortSignal } | undefined;
export function openedNamedRoom(url?: string) {
  if (url && observedNamedRoom && !observedNamedRoom.signal.aborted) {
    // A name link opens before entering its PIN yields the room capability.
    observedNamedRoom.url ??= url;
    if (observedNamedRoom.url === url) return;
  }
  openConnectionInvitation("named");
  observedNamedRoom = { url, signal: connectionAttempt().signal };
}
export function beginNamedConnection(url: string) {
  openedNamedRoom(url);
  const report = beginConnectionTimeline("named");
  observedNamedRoom = { url, signal: report.signal };
  return report;
}

export type BlindService =
  | OperatorService
  | { kind: "custom"; origins: [string, string]; windowMs: number }
  | { kind: "reserved"; host: string; guest: string };

export type PrivateOptions = {
  discovery: "blind" | "exchange";
  directOnly: true;
  recovery: "peers" | "blind";
  lookup: boolean;
  inviterOnly: boolean;
  service?: BlindService;
};
export type RoomConfiguration =
  | {
      discovery: "named";
      transport: { hostedRelay: true } | { directOnly: true };
    }
  | PrivateOptions;

export function roomConfiguration(
  discovery: "named",
  cover: import("../protocol/v4").RoomPolicyV2["coverMode"],
): Extract<RoomConfiguration, { discovery: "named" }>;
export function roomConfiguration(
  discovery: "blind" | "exchange",
  overrides?: Partial<Omit<PrivateOptions, "discovery" | "directOnly">>,
): PrivateOptions;
export function roomConfiguration(
  discovery: RoomConfiguration["discovery"],
  options:
    | Partial<Omit<PrivateOptions, "discovery" | "directOnly">>
    | import("../protocol/v4").RoomPolicyV2["coverMode"] = {},
): RoomConfiguration {
  if (discovery === "named")
    return {
      discovery,
      transport:
        options === "immediate" ? { hostedRelay: true } : { directOnly: true },
    };
  return {
    discovery,
    directOnly: true,
    lookup: true,
    inviterOnly: inviterOnlyPreference(),
    recovery: discovery === "blind" ? "blind" : "peers",
    ...(typeof options === "object" && options),
  };
}
export function roomIceConfig(urls: string[]): RTCConfiguration {
  return { iceServers: urls.length ? [{ urls }] : [] };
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
    if (
      event.key === key ||
      event.key === topologyKey ||
      event.key === lookupKey ||
      event.key === recoveryKey ||
      event.key === null
    ) {
      tabPreference = undefined;
      tabInviterOnly = undefined;
      tabLookup = undefined;
      tabRecovery = undefined;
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

export function operatorOrigin(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 512 || !URL.canParse(value))
    return false;
  const parsed = new URL(value);
  return parsed.protocol === "https:" && parsed.origin === value;
}
export function operatorName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= 128 &&
    value.trim() === value &&
    !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value)
  );
}

/** The host a visitor recognises, or the address as typed if it is not one. */
export const serverHost = (serverUrl: string): string => {
  try {
    return new URL(serverUrl.trim()).host || serverUrl.trim();
  } catch {
    return serverUrl.trim();
  }
};
