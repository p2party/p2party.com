import { pagesForPath } from "../pages/registry";

/**
 * The `<meta name>` in which the prerenderer records the route a page's markup
 * was rendered for. The unrendered shell (development server, native apps)
 * leaves it empty.
 */
export const PRERENDERED_ROUTE = "p2party-route";

/** What 404.html records: its markup is the not-found view for any address. */
export const ANY_UNKNOWN_ROUTE = "*";

/**
 * Set on the `<main>` of every not-found view. The prerenderer refuses to
 * publish a route whose markup carries it (NOT_FOUND_VIEW in
 * scripts/siteRoutes.mjs).
 */
export const NOT_FOUND_VIEW = "data-not-found";

/**
 * Set on <html> by public/route-guard.js, before first paint, when the markup
 * belongs to another address. It hides the content area; main.tsx removes it
 * once the right view is rendered.
 */
export const ROUTE_PENDING = "data-route-pending";

/** The route an address names; the host's trailing slash is not part of it. */
export const routeOf = (pathname: string) =>
  pathname.length > 1 ? pathname.replace(/\/+$/u, "") : pathname;

/**
 * Whether the markup in the page is what the app renders at this address, so
 * React can adopt it rather than replace it.
 *
 * The host answers an unknown address with the landing page's bytes and a 404.
 * Hydrating those would make React discard them only after a mismatch;
 * rendering fresh replaces them directly with the right view.
 */
export const canHydrate = (
  prerendered: string | null | undefined,
  pathname: string,
): boolean => {
  if (!prerendered) return false;
  if (prerendered === ANY_UNKNOWN_ROUTE)
    return pagesForPath(pathname).join() === "NotFound";
  return routeOf(pathname) === prerendered;
};
