import { NATIVE_BUILD } from "./nativeShell";

/**
 * What the page can offer a visitor who might put the site on their home
 * screen:
 * - "prompt": the browser installs it from a button of ours (Chrome on
 *   Android, and the browsers built on Chrome);
 * - "ios": Safari has no such button, so the page says which of Safari's own
 *   menus to use;
 * - "none": nothing to offer. It is already running as an app, the visitor
 *   turned the offer down lately, or the browser has no way to install it.
 */
export type InstallOffer = "none" | "prompt" | "ios";

/** Chrome's `beforeinstallprompt` event, which TypeScript's DOM types lack. */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

/** A turned-down offer stays away for 30 days. */
export const INSTALL_SNOOZE_MS = 30 * 24 * 60 * 60 * 1000;
/** Holds when the offer was turned down: the only thing this feature stores. */
export const INSTALL_STORAGE_KEY = "p2party.install-offer.v1";

/**
 * Whether the browser is Safari on an iPhone or iPad, the one place the page
 * can only explain how to install. The other browsers on iOS (Chrome, Firefox,
 * Edge, Opera, DuckDuckGo, the Google app) and the browsers inside other apps
 * name themselves in the user agent or leave out its Safari token. An iPad
 * asks for desktop sites by default and then calls itself a Mac, so a Mac with
 * a touch screen is an iPad.
 */
export function isIosSafari(userAgent: string, maxTouchPoints = 0): boolean {
  const device =
    /\b(?:iPhone|iPad|iPod)\b/u.test(userAgent) ||
    (/\bMacintosh\b/u.test(userAgent) && maxTouchPoints > 1);
  return (
    device &&
    /\bVersion\/\d/u.test(userAgent) &&
    /\bSafari\//u.test(userAgent) &&
    !/\b(?:CriOS|FxiOS|EdgiOS|OPiOS|OPT|Ddg|DuckDuckGo|GSA|YaBrowser)\b/u.test(
      userAgent,
    )
  );
}

/** What the install offer needs to know about the browser it runs in. */
export interface InstallEnvironment {
  /** Receives the browser's `beforeinstallprompt` and `appinstalled` events. */
  events: EventTarget;
  userAgent: string;
  maxTouchPoints: number;
  /** The main pointer is a finger, as on a phone or tablet, not a mouse. */
  touchFirst: boolean;
  /** The page runs as an installed app rather than in a browser tab. */
  standalone: boolean;
  /** Storage that outlives the tab, where the browser lets the page use any. */
  storage: () => Pick<Storage, "getItem" | "setItem"> | undefined;
  now: () => number;
}

/**
 * The install offer as a store for `useSyncExternalStore`. The offer is one of
 * three words, so every read of an unchanged state is the same value.
 */
export function createAppInstall(environment: InstallEnvironment) {
  const listeners = new Set<() => void>();
  let started = false;
  let ios = false;
  let installed = false;
  let turnedDown = false;
  let pending: BeforeInstallPromptEvent | undefined;
  let current: InstallOffer = "none";

  const refresh = () => {
    const next: InstallOffer =
      installed || turnedDown
        ? "none"
        : pending
          ? "prompt"
          : ios
            ? "ios"
            : "none";
    if (next === current) return;
    current = next;
    for (const listener of listeners) listener();
  };

  const turnedDownRecently = () => {
    try {
      const at = Number(environment.storage()?.getItem(INSTALL_STORAGE_KEY));
      const age = environment.now() - at;
      return at > 0 && age >= 0 && age < INSTALL_SNOOZE_MS;
    } catch {
      return false;
    }
  };

  const turnDown = () => {
    turnedDown = true;
    try {
      environment
        .storage()
        ?.setItem(INSTALL_STORAGE_KEY, String(environment.now()));
    } catch {
      // Without storage the offer stays away for this visit only.
    }
    refresh();
  };

  return {
    /**
     * Start listening. The browser sends `beforeinstallprompt` once, soon
     * after the page loads and before anything has rendered, so this runs
     * from the entry module rather than from a component.
     */
    start() {
      if (started) return;
      started = true;
      installed = environment.standalone;
      turnedDown = turnedDownRecently();
      ios = isIosSafari(environment.userAgent, environment.maxTouchPoints);
      // A desktop browser has its own install button in its address bar, and
      // keeps it: only phones and tablets get an offer of ours. Holding the
      // event back also keeps Chrome's own banner from appearing beside it.
      if (environment.touchFirst)
        environment.events.addEventListener("beforeinstallprompt", (event) => {
          event.preventDefault();
          pending = event as BeforeInstallPromptEvent;
          refresh();
        });
      environment.events.addEventListener("appinstalled", () => {
        installed = true;
        pending = undefined;
        refresh();
      });
      refresh();
    },

    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    offer: (): InstallOffer => current,

    /** Show the browser's own install dialog. Only the "prompt" offer has one. */
    async prompt() {
      const event = pending;
      if (!event) return;
      // An event is good for one dialog. If the visitor declines it, the
      // browser sends a new one later, which turnDown keeps from showing.
      pending = undefined;
      refresh();
      try {
        await event.prompt();
        if ((await event.userChoice).outcome === "dismissed") turnDown();
      } catch {
        // The browser would not show its dialog, so nothing was decided.
      }
    },

    /** The visitor does not want the offer: it stays away for 30 days. */
    dismiss: turnDown,
  };
}

let browserInstall: ReturnType<typeof createAppInstall> | undefined;

// Made on first use, in the browser, so importing this module renders nothing
// differently on the server.
const install = () =>
  (browserInstall ??= createAppInstall({
    events: window,
    userAgent: navigator.userAgent,
    maxTouchPoints: navigator.maxTouchPoints,
    touchFirst: window.matchMedia("(pointer: coarse)").matches,
    standalone:
      window.matchMedia(
        "(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui)",
      ).matches || (navigator as { standalone?: boolean }).standalone === true,
    storage: () => {
      try {
        return window.localStorage;
      } catch {
        return undefined;
      }
    },
    now: () => Date.now(),
  }));

/** Called from the entry module. The apps are installed already. */
export const watchInstall = () => {
  if (!NATIVE_BUILD) install().start();
};

export const subscribeToInstall = (notify: () => void) =>
  NATIVE_BUILD ? () => undefined : install().subscribe(notify);

export const installOffer = (): InstallOffer =>
  NATIVE_BUILD ? "none" : install().offer();

export const promptInstall = () => install().prompt();

export const dismissInstall = () => install().dismiss();
