import { NATIVE_BUILD } from "./nativeShell";

/**
 * Register public/sw.js, the worker that lets a browser offer to install the
 * site as an app. Only the production web bundle does: the apps' bundle is
 * already an app, and a development server's pages are not meant to outlive it.
 * It waits for the page to finish loading so the registration competes with
 * nothing the visitor is waiting for.
 */
export const registerServiceWorker = (): void => {
  if (
    NATIVE_BUILD ||
    import.meta.env?.PROD !== true ||
    !("serviceWorker" in navigator)
  )
    return;
  const register = () => {
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      // The site works without it; a browser that refuses has nothing to report.
      .catch(() => undefined);
  };
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
};
