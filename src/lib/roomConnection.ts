export const DEFAULT_STUN_URLS = ["stun:stun.p2party.com:3478"];

export type BlindService =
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
  { discovery: "named"; directOnly: true } | PrivateOptions;

export function roomConfiguration(
  discovery: "named",
): Extract<RoomConfiguration, { discovery: "named" }>;
export function roomConfiguration(
  discovery: "blind" | "exchange",
  overrides?: Partial<Omit<PrivateOptions, "discovery" | "directOnly">>,
): PrivateOptions;
export function roomConfiguration(
  discovery: RoomConfiguration["discovery"],
  overrides: Partial<Omit<PrivateOptions, "discovery" | "directOnly">> = {},
): RoomConfiguration {
  if (discovery === "named") return { discovery, directOnly: true };
  return {
    discovery,
    directOnly: true,
    lookup: true,
    inviterOnly: inviterOnlyPreference(),
    recovery: discovery === "blind" ? "blind" : "peers",
    ...overrides,
  };
}
export function roomIceConfig(urls: string[]): RTCConfiguration {
  return { iceServers: urls.length ? [{ urls }] : [] };
}
const key = "p2party.room-connection.v1";
let tabPreference: boolean | undefined;
const topologyKey = "p2party.private-group.connections.v1";
let tabInviterOnly: boolean | undefined;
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
    if (event.key === key || event.key === topologyKey || event.key === null) {
      tabPreference = undefined;
      tabInviterOnly = undefined;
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
