import { afterEach, expect, mock, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { BASE64URL } from "@p2party/protocol";
import { RoomConnectionChoice } from "../src/components/RoomFacts";
import {
  alertRoomText,
  clearRoomAlerts,
  getRoomAlertTicket,
  requestRoomAlertPermission,
  roomAlertMode,
  selectRoomAlertMode,
  selectSendRoomAlerts,
  sendsRoomAlerts,
  sendRoomAlert,
  UnsupportedPushProvider,
} from "../src/lib/roomAlerts";
import { hostedTextOptions } from "../src/lib/hostedText";
import { hostedPilot } from "../src/lib/siteServers";
import {
  markRoomRead,
  pageTitle,
  restoreRoomUnread,
  roomUnread,
  watchTranscript,
} from "../src/lib/roomUnread";

const restore: (() => void)[] = [];
function replace(key: string, value: unknown) {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, value });
  restore.push(() => {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  });
}
afterEach(() => {
  markRoomRead();
  while (restore.length) restore.pop()!();
});

const service = hostedPilot.stores[0] + "/service/alerts/v1/";
function browser() {
  const win = new EventTarget();
  const doc = Object.assign(new EventTarget(), {
    hidden: true,
    title: "Room · p2party",
    hasFocus: () => !doc.hidden,
  });
  const settings = new Map<string, string>();
  let subscribed = false;
  const subscription = {
    endpoint: "https://push.example/device",
    unsubscribe: mock(async () => {
      subscribed = false;
      return true;
    }),
  };
  const manager = {
    getSubscription: mock(async () => (subscribed ? subscription : null)),
    subscribe: mock<
      (options: PushSubscriptionOptionsInit) => Promise<typeof subscription>
    >(async () => {
      subscribed = true;
      return subscription;
    }),
  };
  const notifications = {
    permission: "default" as NotificationPermission,
    requestPermission: mock(async (): Promise<NotificationPermission> => {
      notifications.permission = "granted";
      return notifications.permission;
    }),
  };
  const showNotification = mock<
    (title: string, options: NotificationOptions) => Promise<void>
  >(async () => {});
  const applicationServerKey = Uint8Array.of(4, ...new Uint8Array(64));
  let offers = 0;
  const request = mock<
    (url: string, options: RequestInit) => Promise<Response>
  >(async (url) => {
    if (url === service + "key")
      return Response.json({
        publicKey: applicationServerKey.toBase64(BASE64URL),
      });
    if (url === service + "subscribe")
      return Response.json({ ticket: "ticket_" + ++offers });
    if (url === service + "notify") return new Response(null, { status: 204 });
    throw Error("Unexpected URL");
  });
  replace("window", win);
  replace("document", doc);
  replace("localStorage", {
    getItem: (key: string) => settings.get(key) ?? null,
    setItem: (key: string, value: string) => settings.set(key, value),
    removeItem: (key: string) => settings.delete(key),
  });
  replace("Notification", notifications);
  replace("PushManager", class {});
  replace("navigator", {
    serviceWorker: {
      getRegistration: async () => ({ pushManager: manager, showNotification }),
    },
  });
  replace("fetch", request);
  return {
    win,
    doc,
    settings,
    notifications,
    showNotification,
    manager,
    subscription,
    request,
    applicationServerKey,
  };
}

test("Settings offers three modes, explains correlation and separates outgoing alerts", () => {
  const html = renderToStaticMarkup(<RoomConnectionChoice />);
  expect(html).toMatch(/type="radio"(?=[^>]*value="local")[^>]*checked=""/u);
  for (const phrase of [
    "This browser while open",
    "Web Push when closed",
    "IP",
    "subscription address",
    "Home Screen",
    "Remember rooms on this device",
    "Send Web Push alerts for other members",
  ])
    expect(html).toContain(phrase);
  expect(
    renderToStaticMarkup(<RoomConnectionChoice consentOnly />),
  ).not.toContain("Web Push");
});

test("local alerts count unseen texts without permission prompts, subscriptions or network calls", async () => {
  const { win, doc, notifications, manager, request, showNotification } =
    browser();
  expect(roomAlertMode()).toBe("local");
  await alertRoomText(5);
  await alertRoomText(7);
  expect(doc.title).toBe("(2) Room · p2party");
  expect(await getRoomAlertTicket()).toBeUndefined();
  expect(notifications.requestPermission).not.toHaveBeenCalled();
  expect(showNotification).not.toHaveBeenCalled();
  win.dispatchEvent(new Event("focus"));
  expect(roomUnread()).toEqual({ first: 5, count: 2 });
  markRoomRead();
  expect(doc.title).toBe("Room · p2party");
  await requestRoomAlertPermission();
  await alertRoomText(8);
  expect(showNotification).toHaveBeenCalledWith("p2party", {
    body: "Check your room for new messages.",
    tag: "p2party-room-text",
  });
  doc.hidden = false;
  doc.dispatchEvent(new Event("visibilitychange"));
  expect(doc.title).toBe("(1) Room · p2party");
  markRoomRead();
  const stop = watchTranscript(() => true);
  await alertRoomText(9);
  stop();
  expect(doc.title).toBe("Room · p2party");
  expect(showNotification).toHaveBeenCalledTimes(1);
  expect(request).not.toHaveBeenCalled();
  expect(manager.subscribe).not.toHaveBeenCalled();
  expect(manager.getSubscription).not.toHaveBeenCalled();
});

test("reloading skips gaps, own texts and pending files when locating unread texts", () => {
  const { doc, showNotification } = browser();
  restoreRoomUnread(101, [
    { id: 2, mine: false },
    { id: 102, mine: false, attachment: { mimeType: "image/png" } },
    { id: 103, mine: true },
    { id: 104, mine: false },
    { id: 205, mine: false },
  ]);
  expect(roomUnread()).toEqual({ first: 104, count: 2 });
  expect(doc.title).toBe("(2) Room · p2party");
  expect(showNotification).not.toHaveBeenCalled();
});

test("a focused article still receives a generic alert and returning to the room retains the unread boundary", async () => {
  const { doc, notifications } = browser();
  doc.hidden = false;
  notifications.permission = "granted";
  const postMessage = mock(() => {});
  replace("navigator", { serviceWorker: { controller: { postMessage } } });
  pageTitle("Blog");
  await alertRoomText(8);
  expect(postMessage).toHaveBeenCalledWith({ type: "p2party-room-text" });
  expect(doc.title).toBe("(1) Blog");
  const stop = watchTranscript(() => false);
  pageTitle("Room");
  await alertRoomText(9);
  expect(roomUnread()).toEqual({ first: 8, count: 2 });
  expect(doc.title).toBe("(2) Room");
  expect(postMessage).toHaveBeenCalledTimes(1);
  markRoomRead();
  stop();
  expect(doc.title).toBe("Room");
  expect(roomUnread()).toBeNull();
});

test("Web Push uses a fresh ticket per peer with no credentials, room or message in requests", async () => {
  const { settings, manager, subscription, request, applicationServerKey } =
    browser();
  await selectRoomAlertMode("push");
  expect(manager.subscribe).toHaveBeenCalledWith({
    userVisibleOnly: true,
    applicationServerKey,
  });
  // ticket_1 was used only to validate this browser's subscription.
  expect(await getRoomAlertTicket()).toBe("ticket_2");
  expect(await getRoomAlertTicket()).toBe("ticket_3");
  await sendRoomAlert("ticket_3");
  const calls = request.mock.calls;
  expect(
    calls.map(([url, options]) => [url, options.method ?? "GET", options.body]),
  ).toEqual([
    [service + "key", "GET", undefined],
    [
      service + "subscribe",
      "POST",
      JSON.stringify({ endpoint: subscription.endpoint }),
    ],
    [
      service + "subscribe",
      "POST",
      JSON.stringify({ endpoint: subscription.endpoint }),
    ],
    [
      service + "subscribe",
      "POST",
      JSON.stringify({ endpoint: subscription.endpoint }),
    ],
    [service + "notify", "POST", JSON.stringify({ ticket: "ticket_3" })],
  ]);
  for (const [, options] of calls)
    expect(options).toMatchObject({
      credentials: "omit",
      referrerPolicy: "no-referrer",
      redirect: "error",
      cache: "no-store",
    });
  expect([...settings.values()]).toEqual(["push"]);
  await selectRoomAlertMode("local");
  expect(subscription.unsubscribe).toHaveBeenCalledTimes(1);
  expect(await getRoomAlertTicket()).toBeUndefined();
  await selectRoomAlertMode("push");
  await clearRoomAlerts();
  expect(subscription.unsubscribe).toHaveBeenCalledTimes(2);
  expect(settings.size).toBe(0);
});

test("a relay that rejects the browser's provider rolls back the subscription", async () => {
  const { request, subscription, applicationServerKey } = browser();
  request.mockResolvedValueOnce(
    Response.json({ publicKey: applicationServerKey.toBase64(BASE64URL) }),
  );
  request.mockResolvedValueOnce(new Response(null, { status: 400 }));
  await expect(selectRoomAlertMode("push")).rejects.toThrow(
    UnsupportedPushProvider,
  );
  expect(roomAlertMode()).toBe("local");
  expect(subscription.unsubscribe).toHaveBeenCalledTimes(1);
  expect(await getRoomAlertTicket()).toBeUndefined();
  expect(request).toHaveBeenCalledTimes(2);
});

test("disabled alerts leave the tab quiet and outgoing alerts have their own control", async () => {
  const { request, doc, notifications } = browser();
  await selectRoomAlertMode("off");
  await alertRoomText(1);
  expect(doc.title).toBe("Room · p2party");
  expect(sendsRoomAlerts()).toBe(false);
  await sendRoomAlert("requested_alert");
  expect(request).not.toHaveBeenCalled();
  selectSendRoomAlerts(true);
  expect(sendsRoomAlerts()).toBe(true);
  await sendRoomAlert("requested_alert");
  expect(request).toHaveBeenCalledTimes(1);
  await sendRoomAlert("not a ticket");
  await sendRoomAlert("x".repeat(4097));
  selectSendRoomAlerts(false);
  await sendRoomAlert("requested_alert");
  expect(request).toHaveBeenCalledTimes(1);
  expect(notifications.requestPermission).not.toHaveBeenCalled();
});

test("refusing permission or losing server access does not subscribe or interrupt local alerts", async () => {
  const { notifications, request, manager } = browser();
  notifications.permission = "denied";
  await expect(selectRoomAlertMode("push")).rejects.toThrow();
  expect(notifications.requestPermission).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
  notifications.permission = "granted";
  request.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await expect(selectRoomAlertMode("push")).rejects.toThrow();
  expect(manager.subscribe).not.toHaveBeenCalled();
  expect(roomAlertMode()).toBe("local");
  await selectRoomAlertMode("push");
  request.mockResolvedValueOnce(Response.json({ ticket: "not a ticket" }));
  expect(await getRoomAlertTicket()).toBeUndefined();
  request.mockRejectedValueOnce(Error("offline"));
  expect(await getRoomAlertTicket()).toBeUndefined();
  await clearRoomAlerts();
});

test("turning off push unsubscribes and drops any ticket still being issued", async () => {
  const { subscription, request, doc } = browser();
  await selectRoomAlertMode("push");
  await alertRoomText(1);
  const started = Promise.withResolvers<void>();
  const response = Promise.withResolvers<Response>();
  request.mockImplementationOnce(async () => {
    started.resolve();
    return response.promise;
  });
  const pending = getRoomAlertTicket();
  await started.promise;
  await selectRoomAlertMode("off");
  response.resolve(Response.json({ ticket: "stale" }));
  expect(await pending).toBeUndefined();
  expect(subscription.unsubscribe).toHaveBeenCalledTimes(1);
  expect(doc.title).toBe("Room · p2party");
});

test("a purge during a permission prompt prevents any later subscription", async () => {
  const { notifications, manager, request } = browser();
  const permission = Promise.withResolvers<NotificationPermission>();
  notifications.requestPermission.mockImplementationOnce(
    () => permission.promise,
  );
  const pending = selectRoomAlertMode("push");
  await clearRoomAlerts();
  permission.resolve("granted");
  await pending;
  expect(roomAlertMode()).toBe("local");
  expect(manager.subscribe).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
});

test("a durable Push subscription is removed if the browser blocks saving the opt-in", async () => {
  const { subscription } = browser();
  replace("localStorage", {
    getItem: () => null,
    setItem() {
      throw Error("Storage blocked");
    },
  });
  await expect(selectRoomAlertMode("push")).rejects.toThrow();
  expect(subscription.unsubscribe).toHaveBeenCalledTimes(1);
  expect(roomAlertMode()).toBe("local");
});

test("both validators receive the proof and serve public deletion markers", async () => {
  const { request } = browser();
  const { textBoard } = hostedTextOptions(() => true, true);
  const signal = new AbortController().signal;
  const proof = new Uint8Array(32).fill(1);
  const commitment = new Uint8Array(32).fill(2);
  for (const board of textBoard) {
    const url = board.origin + "/service/text/v1";
    request.mockImplementationOnce(
      async () => new Response(null, { status: 204 }),
    );
    await board.ack!(proof, signal);
    expect(request).toHaveBeenLastCalledWith(
      url + "/ack",
      expect.objectContaining({
        method: "POST",
        body: proof,
        credentials: "omit",
        referrerPolicy: "no-referrer",
      }),
    );
    const row = new Uint8Array(40);
    new DataView(row.buffer).setBigInt64(0, 7n);
    row.set(commitment, 8);
    request.mockImplementationOnce(
      async () =>
        new Response(row, {
          headers: { "Content-Type": "application/octet-stream" },
        }),
    );
    expect(await board.cleared!(6n, signal)).toEqual([
      { cursor: 7n, commitment },
    ]);
    expect(request).toHaveBeenLastCalledWith(
      url + "/cleared/6",
      expect.objectContaining({ method: "GET" }),
    );
  }
});

test("the two hosted feeds and both push paths recheck room consent before each request", async () => {
  const { request } = browser();
  let active = true;
  const { textBoard, textAlerts } = hostedTextOptions(() => active, false);
  expect(textBoard.map((b) => b.origin)).toEqual(hostedPilot.stores);
  await selectRoomAlertMode("push");
  const pending = textAlerts.ticket();
  active = false;
  expect(await pending).toBeUndefined();
  const signal = new AbortController().signal;
  for (const board of textBoard) {
    await expect(board.post(new Uint8Array(80), signal)).rejects.toThrow(
      "permissions",
    );
    await expect(board.read(0n, signal)).rejects.toThrow("permissions");
    await expect(board.ack!(new Uint8Array(32), signal)).rejects.toThrow(
      "permissions",
    );
    await expect(board.cleared!(0n, signal)).rejects.toThrow("permissions");
  }
  await expect(textAlerts.notify("push_ticket")).rejects.toThrow("permissions");
  await expect(textAlerts.ticket()).rejects.toThrow("permissions");
  expect(request).toHaveBeenCalledTimes(2);
});
