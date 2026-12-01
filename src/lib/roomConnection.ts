export const DEFAULT_STUN_URLS = ["stun:stun.p2party.com:3478"];

export function namedRoomIceConfig(
  configuredUrls: string[],
  requireRelay: boolean,
): RTCConfiguration {
  // Signaling adds the operator's current TURN credentials to this configuration.
  const urls = requireRelay
    ? configuredUrls.filter((url) => /^turns?:/i.test(url.trim()))
    : configuredUrls;
  return { iceServers: urls.length ? [{ urls }] : [] };
}
const key = "p2party.room-connection.v1";
let tabPreference: boolean | undefined;
export function relayOnly(): boolean {
  try {
    return tabPreference ?? localStorage.getItem(key) === "relay";
  } catch {
    return tabPreference ?? true;
  }
}
export function selectRelayOnly(relay: boolean) {
  tabPreference = relay;
  try {
    localStorage.setItem(key, relay ? "relay" : "auto");
  } catch {
    /* This tab still uses the selected route. */
  }
  window.dispatchEvent(new Event(key));
}
export function onRoomConnection(listener: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key === key || event.key === null) {
      tabPreference = undefined;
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
