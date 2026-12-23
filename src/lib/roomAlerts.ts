import { fromBase64Url } from "@p2party/protocol";
import { hostedPilot } from "./siteServers";
import { installRoomByteEncoding } from "./roomByteEncoding";

export type RoomAlertMode = "off" | "local" | "push";
export class UnsupportedPushProvider extends Error {}
const MODE = "p2party.private-group.alerts.v1";
const SEND = "p2party.private-group.send-alerts.v1";
const SERVICE = hostedPilot.stores[0] + "/service/alerts/v1/";
const TAG = "p2party-room-text";
const tab = new Map<string, string>();
let change = 0;

function setting(key: string) {
  try {
    return tab.get(key) ?? localStorage.getItem(key);
  } catch {
    return tab.get(key);
  }
}
function remember(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
    tab.delete(key);
  } catch {
    // A durable subscription needs a durable opt-in.
    if (value === "push") throw Error("Storage is unavailable.");
    tab.set(key, value);
  }
  window.dispatchEvent(new Event(MODE));
}

export function roomAlertMode(): RoomAlertMode {
  const mode = setting(MODE);
  return mode === "off" || mode === "push" ? mode : "local";
}
export const sendsRoomAlerts = () => {
  const choice = setting(SEND);
  return choice === "on" || (!choice && roomAlertMode() === "push");
};
export const selectSendRoomAlerts = (on: boolean) =>
  remember(SEND, on ? "on" : "off");

export function onRoomAlerts(listener: () => void) {
  const storage = (event: StorageEvent) => {
    if (event.key !== null && event.key !== MODE && event.key !== SEND) return;
    if (event.key !== SEND) ++change;
    if (event.key === null) tab.clear();
    else tab.delete(event.key);
    if (roomAlertMode() === "off") clearUnread();
    listener();
  };
  window.addEventListener(MODE, listener);
  window.addEventListener("storage", storage);
  window.addEventListener("focus", listener);
  return () => {
    window.removeEventListener(MODE, listener);
    window.removeEventListener("storage", storage);
    window.removeEventListener("focus", listener);
  };
}

export const roomAlertPermission = () =>
  typeof Notification === "undefined" ? "unavailable" : Notification.permission;

/** Only called directly from a Settings gesture. */
export async function requestRoomAlertPermission() {
  const current = roomAlertPermission();
  if (current === "unavailable") throw Error("Notifications are unavailable.");
  const permission =
    current === "default" ? await Notification.requestPermission() : current;
  window.dispatchEvent(new Event(MODE));
  if (permission !== "granted") throw Error("Notifications were not allowed.");
}

const registration = () => navigator.serviceWorker?.getRegistration("/");
async function unsubscribe() {
  const manager = (await registration())?.pushManager;
  const subscription = await manager?.getSubscription();
  if (
    subscription &&
    !(await subscription.unsubscribe()) &&
    (await manager?.getSubscription())
  )
    throw Error("Could not unsubscribe.");
}

async function request(
  path: "key" | "subscribe" | "notify",
  body?: { endpoint: string } | { ticket: string },
) {
  const response = await fetch(SERVICE + path, {
    cache: "no-store",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
    ...(body && {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  if (path === "subscribe" && response.status === 400)
    throw new UnsupportedPushProvider();
  if (!response.ok) throw Error("Room alerts are unavailable.");
  return response;
}

/** The sole subscription path. Reading an offer never asks for permission. */
export async function selectRoomAlertMode(mode: RoomAlertMode): Promise<void> {
  const current = ++change;
  if (mode !== "push") {
    if (roomAlertMode() === "push") await unsubscribe();
    if (current !== change) return;
    remember(MODE, mode);
    if (mode === "off") clearUnread();
    return;
  }
  if (!navigator.serviceWorker || typeof PushManager === "undefined")
    throw Error("Web Push is unavailable.");
  await requestRoomAlertPermission();
  if (current !== change) return;
  const manager = (await registration())?.pushManager;
  if (!manager) throw Error("Web Push is unavailable.");
  const { publicKey } = await (await request("key")).json();
  if (typeof publicKey !== "string" || publicKey.length !== 87)
    throw Error("Invalid Web Push key.");
  installRoomByteEncoding();
  const applicationServerKey = fromBase64Url(publicKey);
  if (applicationServerKey.length !== 65 || applicationServerKey[0] !== 4)
    throw Error("Invalid Web Push key.");
  const existing = await manager.getSubscription();
  const oldKey = existing?.options?.applicationServerKey;
  if (current !== change) return;
  if (
    oldKey &&
    existing &&
    new Uint8Array(oldKey).toHex() !== applicationServerKey.toHex()
  )
    await existing.unsubscribe();
  if (current !== change) return;
  const subscription = await manager.subscribe({
    userVisibleOnly: true,
    applicationServerKey,
  });
  if (current !== change) {
    await subscription.unsubscribe();
    return;
  }
  try {
    // Validate provider support now. Discard this test ticket so each
    // subsequent peer gets a separate, freshly issued capability.
    await issueTicket(subscription);
    if (current !== change) {
      await subscription.unsubscribe();
      return;
    }
    remember(MODE, "push");
  } catch (error) {
    await subscription.unsubscribe();
    if (current === change && roomAlertMode() === "push")
      remember(MODE, "local");
    throw error;
  }
}

const validTicket = (value: unknown): value is string =>
  typeof value === "string" &&
  value.length <= 4096 &&
  /^[A-Za-z0-9_-]+$/u.test(value);

const optedIn = () =>
  roomAlertMode() === "push" && roomAlertPermission() === "granted";

async function issueTicket({ endpoint }: PushSubscription) {
  const response = await request("subscribe", { endpoint });
  const { ticket } = await response.json();
  if (!validTicket(ticket)) throw Error("Invalid Web Push ticket.");
  return ticket;
}

/** Request a new opaque ticket per offer. Never give the endpoint to a peer. */
export async function getRoomAlertTicket(
  allowed: () => boolean = () => true,
): Promise<string | undefined> {
  if (!optedIn()) return;
  const current = change;
  try {
    const subscription = await (
      await registration()
    )?.pushManager?.getSubscription();
    if (!subscription || current !== change || !optedIn() || !allowed()) return;
    const ticket = await issueTicket(subscription);
    if (current === change && optedIn() && allowed()) return ticket;
  } catch {
    // Missing Push support or an unavailable service does not interrupt joining.
  }
}

/** A peer can request a wakeup independently of this browser's own alerts. */
export async function sendRoomAlert(ticket: string): Promise<void> {
  if (!sendsRoomAlerts() || !validTicket(ticket)) return;
  try {
    await request("notify", { ticket });
  } catch {
    // A missed wakeup does not affect delivery of the encrypted text.
  }
}

let unread = 0;
let prefix = "";
function clearUnread() {
  if (!unread) return;
  window.removeEventListener("focus", clearUnread);
  document.removeEventListener("visibilitychange", visible);
  if (document.title.startsWith(prefix))
    document.title = document.title.slice(prefix.length);
  unread = 0;
  prefix = "";
}
function visible() {
  if (!document.hidden) clearUnread();
}

/** The room calls this only for verified incoming text. No content, names,
 * links or room IDs are passed to the OS, service worker or notification. */
export async function alertRoomText(): Promise<void> {
  if (typeof document === "undefined" || roomAlertMode() === "off") return;
  if (!document.hidden && document.hasFocus()) return;
  if (!unread) {
    window.addEventListener("focus", clearUnread);
    document.addEventListener("visibilitychange", visible);
  }
  const title = document.title.startsWith(prefix)
    ? document.title.slice(prefix.length)
    : document.title;
  prefix = "(" + ++unread + ") ";
  document.title = prefix + title;
  if (roomAlertPermission() !== "granted") return;
  try {
    const worker = await registration();
    if (!unread || roomAlertMode() === "off") return;
    const options = { body: "Check your room for new messages.", tag: TAG };
    if (worker) await worker.showNotification("p2party", options);
    else {
      const alert = new Notification("p2party", options);
      alert.onclick = () => {
        alert.close();
        window.focus();
      };
    }
  } catch {
    // The title still shows unread messages on browsers without OS alerts.
  }
}

export async function clearRoomAlerts(): Promise<void> {
  ++change;
  clearUnread();
  if (typeof window === "undefined") return;
  tab.clear();
  try {
    await unsubscribe();
  } finally {
    localStorage.removeItem(MODE);
    localStorage.removeItem(SEND);
    window.dispatchEvent(new Event(MODE));
  }
}
