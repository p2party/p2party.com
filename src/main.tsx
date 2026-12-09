import { StrictMode } from "react";
import { flushSync } from "react-dom";
import { createRoot, hydrateRoot } from "react-dom/client";

import "./index.css";
// Before anything can open a room: what the SDK's room needs from this site.
import "./lib/roomEnvironment";
import App from "./App";
import { resolvePages } from "./pages/registry";
import { directoryAddress } from "./pages/routeTable";
import {
  canHydrate,
  PRERENDERED_ROUTE,
  ROUTE_PENDING,
} from "./lib/prerenderedRoute";
import { forgetRetiredRooms } from "./lib/retiredRooms";
import { legacyBlindChatPath } from "./lib/blindChatPaths";
import { NATIVE_BUILD } from "./lib/nativeShell";
import { watchInstall } from "./lib/appInstall";
import { registerServiceWorker } from "./lib/serviceWorker";

// Words-and-PIN rooms are retired. What they kept in this browser's storage
// goes now, on every route and before anything renders, so a visit that
// never opens a room still removes it.
forgetRetiredRooms(() => window.localStorage);

// Chrome sends its one `beforeinstallprompt` soon after the page loads, which
// can be before the route's modules below have been resolved, so listening
// for it starts here rather than in the banner that shows it.
watchInstall();
registerServiceWorker();

// On Android and iOS, opened attachments and saved room QR codes are copies in
// the cache folder, and earlier builds left copies in the app's documents.
// Nothing tells the app when a viewer is done with one, so the copies earlier
// runs left behind are removed at each start. This runs in the background and
// is not awaited: a file opened within the first moments of a start could be
// removed along with them. Imported only here, so the web's entry chunk does
// not load the Filesystem plugin, and only in the apps' bundle, so the web's
// does not load Capacitor at all.
if (NATIVE_BUILD)
  void Promise.all([
    import("@capacitor/core"),
    import("@capacitor/filesystem"),
    import("./protocol/attachmentOpen"),
  ])
    .then(([{ Capacitor }, { Filesystem }, { removeNativeFilesAtStartup }]) =>
      Capacitor.isNativePlatform()
        ? removeNativeFilesAtStartup(Capacitor.getPlatform(), Filesystem)
        : undefined,
    )
    .catch((error: unknown) => {
      console.error("Could not remove earlier attachment copies", error);
    });

const container = document.getElementById("root")!;

// The bucket answers /protocol/index.html with the /protocol/ page, but the
// route table knows only /protocol/, and would render "Page not found" there.
// The address bar is moved to the directory before anything renders; the query
// and the fragment, which can carry a room invitation, are kept.
{
  const { pathname, search, hash } = window.location;
  const directory = directoryAddress(pathname);
  const blindChat = legacyBlindChatPath(directory, hash);
  if (blindChat || directory !== pathname)
    window.history.replaceState(
      window.history.state,
      "",
      blindChat ?? directory + search + hash,
    );
}

/**
 * Adopt the prerendered page rather than replacing it.
 *
 * Every route is rendered to static HTML at build time by entry-server, so the
 * markup in the container is React's own output and can be hydrated. That was
 * not true before: the prerenderer used to snapshot a live DOM with Playwright,
 * which produces markup hydration cannot match (no text-node separators), so
 * the only options were to throw the page away -- 300ms of blank on the landing
 * page, 364ms on the blog -- or to hide the wipe behind a second copy.
 *
 * The route's own modules are resolved BEFORE hydrating. Hydrating a Suspense
 * boundary whose content is not ready makes React discard the server markup and
 * render the fallback, which for a boundary with no fallback is the blank page
 * this whole exercise is about. Every other route stays lazy, so this costs one
 * chunk, the one being looked at.
 */
const boot = async () => {
  const prerendered = container.hasChildNodes();
  const pages = prerendered
    ? await resolvePages(window.location.pathname)
    : undefined;

  const app = (
    <StrictMode>
      <App pages={pages} />
    </StrictMode>
  );

  // The markup is adopted only at the address it was rendered for. Anywhere
  // else (an unknown address answered with the landing page) it is replaced in
  // one synchronous render, so the stale page is never shown next to the right
  // one: public/route-guard.js has kept its content hidden until now.
  const route = document.querySelector<HTMLMetaElement>(
    `meta[name="${PRERENDERED_ROUTE}"]`,
  )?.content;
  if (prerendered && canHydrate(route, window.location.pathname))
    hydrateRoot(container, app);
  else {
    const root = createRoot(container);
    if (prerendered) flushSync(() => root.render(app));
    else root.render(app);
  }
  document.documentElement.removeAttribute(ROUTE_PENDING);
};

void boot();
