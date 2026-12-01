import { PUBLIC_ORIGIN } from "./resolveInviteOrigin";
declare const __NATIVE_BUILD__: boolean | undefined;

/**
 * Whether this bundle was built for the Android and iOS apps
 * (`vite build --mode native`). vite.config.ts defines __NATIVE_BUILD__ as a
 * literal, so in the web bundles every branch behind this is removed, and with
 * it the Capacitor code those branches import. Bundles made without Vite (the
 * unit tests, the e2e fixtures) are web bundles.
 */
export const NATIVE_BUILD =
  typeof __NATIVE_BUILD__ !== "undefined" && __NATIVE_BUILD__ === true;

interface CapacitorBridge {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
}

/**
 * "android" or "ios" inside the apps, "web" everywhere else. The apps' native
 * bridge defines `window.Capacitor` before any page script runs, so this
 * answers what Capacitor.getPlatform() would without loading @capacitor/core;
 * the native build in a plain browser answers "web", as Capacitor does.
 */
export const nativePlatform = (): string => {
  if (!NATIVE_BUILD) return "web";
  const bridge = (globalThis as { Capacitor?: CapacitorBridge }).Capacitor;
  return bridge?.isNativePlatform?.() === true
    ? (bridge.getPlatform?.() ?? "web")
    : "web";
};

/** Whether the page runs inside one of the apps. */
export const isNativeShell = (): boolean => nativePlatform() !== "web";

/**
 * The address a link to one of the site's own documents should use. In the
 * apps the wallet's pages are the website's, as src/lib/walletRestore.ts's
 * walletDocumentHref says; the header and every link use this copy so the
 * web bundle's entry does not load Capacitor for that one question.
 * tests/nativeWalletLinks.test.ts checks the two agree.
 */
export const documentHref = (href: string, native = isNativeShell()) => {
  if (!native || !/^\/wallet(?:[/?#]|$)/u.test(href)) return href;
  return PUBLIC_ORIGIN + href.replace(/^\/wallet(?=[?#]|$)/u, "/wallet/");
};
