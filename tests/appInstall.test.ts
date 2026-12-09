import { describe, expect, mock, test } from "bun:test";

import {
  INSTALL_SNOOZE_MS,
  INSTALL_STORAGE_KEY,
  createAppInstall,
  isIosSafari,
} from "../src/lib/appInstall";

import type { InstallEnvironment } from "../src/lib/appInstall";

const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const IPAD_AS_MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
const ANDROID_CHROME =
  "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36";
const START = Date.UTC(2026, 11, 9);

describe("telling Safari on iOS from the other browsers there", () => {
  test("recognises an iPhone and an iPad that asks for desktop sites", () => {
    expect(isIosSafari(IPHONE_SAFARI)).toBe(true);
    expect(isIosSafari(IPAD_AS_MAC, 5)).toBe(true);
  });

  test("does not take a Mac, Android or another iOS browser for it", () => {
    expect(isIosSafari(IPAD_AS_MAC, 0)).toBe(false);
    expect(isIosSafari(ANDROID_CHROME, 5)).toBe(false);
    for (const token of [
      "CriOS/126.0.6478.153",
      "FxiOS/127.0",
      "EdgiOS/126.2592.87",
      "OPiOS/16.0",
      "DuckDuckGo/7",
    ])
      expect(
        isIosSafari(
          IPHONE_SAFARI.replace("Safari/604.1", token + " Safari/604.1"),
        ),
      ).toBe(false);
    // Another app's web view names neither Version nor Safari.
    expect(
      isIosSafari(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
      ),
    ).toBe(false);
  });
});

const visit = ({
  userAgent = ANDROID_CHROME,
  touchFirst = true,
  standalone = false,
  saved = new Map<string, string>(),
  now = START,
  storage,
}: {
  userAgent?: string;
  touchFirst?: boolean;
  standalone?: boolean;
  saved?: Map<string, string>;
  now?: number;
  storage?: InstallEnvironment["storage"];
} = {}) => {
  const events = new EventTarget();
  const install = createAppInstall({
    events,
    userAgent,
    maxTouchPoints: touchFirst ? 5 : 0,
    touchFirst,
    standalone,
    storage:
      storage ??
      (() => ({
        getItem: (key: string) => saved.get(key) ?? null,
        setItem: (key: string, value: string) => {
          saved.set(key, value);
        },
      })),
    now: () => now,
  });
  install.start();
  return { install, events, saved };
};

/** Chrome's `beforeinstallprompt`, which the page cancels to hold back Chrome's own banner. */
const installPrompt = (outcome: "accepted" | "dismissed" = "accepted") =>
  Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
    prompt: mock(() => Promise.resolve()),
    userChoice: Promise.resolve({ outcome }),
  });

describe("the install offer", () => {
  test("a phone gets a button for the browser's install dialog, and Chrome's own banner is held back", () => {
    const { install, events } = visit();
    expect(install.offer()).toBe("none");
    const event = installPrompt();
    events.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(install.offer()).toBe("prompt");
  });

  test("a desktop browser keeps its own install button and gets no offer", () => {
    const { install, events } = visit({ touchFirst: false });
    const event = installPrompt();
    events.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(install.offer()).toBe("none");
  });

  test("the dialog opens once, and accepting it ends the offer", async () => {
    const { install, events, saved } = visit();
    const event = installPrompt("accepted");
    events.dispatchEvent(event);
    await install.prompt();
    await install.prompt();
    expect(event.prompt).toHaveBeenCalledTimes(1);
    expect(install.offer()).toBe("none");
    expect(saved.size).toBe(0);
  });

  test("declining the dialog keeps the offer away, even when the browser sends another event", async () => {
    const { install, events, saved } = visit();
    events.dispatchEvent(installPrompt("dismissed"));
    await install.prompt();
    // The time of the choice is the only thing stored.
    expect([...saved]).toEqual([[INSTALL_STORAGE_KEY, String(START)]]);
    events.dispatchEvent(installPrompt());
    expect(install.offer()).toBe("none");
  });

  test("Safari on iOS is shown how to install, as it has no button to offer", () => {
    expect(visit({ userAgent: IPHONE_SAFARI }).install.offer()).toBe("ios");
  });

  test("an installed app is offered nothing", () => {
    const { install, events } = visit({
      userAgent: IPHONE_SAFARI,
      standalone: true,
    });
    events.dispatchEvent(installPrompt());
    expect(install.offer()).toBe("none");
  });

  test("installing from the browser's own menu ends the offer", () => {
    const { install, events } = visit();
    events.dispatchEvent(installPrompt());
    events.dispatchEvent(new Event("appinstalled"));
    expect(install.offer()).toBe("none");
  });

  test("dismissing keeps the offer away for 30 days and no longer", () => {
    const first = visit({ userAgent: IPHONE_SAFARI });
    first.install.dismiss();
    expect(first.install.offer()).toBe("none");
    const later = (ms: number) =>
      visit({
        userAgent: IPHONE_SAFARI,
        saved: first.saved,
        now: START + ms,
      }).install.offer();
    expect(later(INSTALL_SNOOZE_MS - 1)).toBe("none");
    expect(later(INSTALL_SNOOZE_MS)).toBe("ios");
    // A clock set back must not hide the offer for good.
    expect(later(-1)).toBe("ios");
  });

  test("a browser without storage still honours a dismissal for the visit", () => {
    const { install } = visit({
      userAgent: IPHONE_SAFARI,
      storage: () => {
        throw new Error("storage is blocked");
      },
    });
    expect(install.offer()).toBe("ios");
    install.dismiss();
    expect(install.offer()).toBe("none");
  });

  test("subscribers hear of a change once, and not of a repeat", () => {
    const { install, events } = visit();
    const heard = mock(() => undefined);
    install.subscribe(heard);
    events.dispatchEvent(installPrompt());
    events.dispatchEvent(installPrompt());
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
