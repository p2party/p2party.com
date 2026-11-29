import { pagesForPath, routeOf } from "../pages/registry";

/**
 * Fetching a route's code before it is asked for.
 *
 * Every prerendered page carries, in an inert JSON element, the chunks each
 * page module needs (scripts/prerender.mjs writes it from the build manifest).
 * A link that is pointed at, focused or touched adds a modulepreload for each
 * chunk of its route, and an idle page does the same for the likeliest next
 * routes. modulepreload fetches and compiles a module without running it, so
 * the room code (whose SDK opens a database worker as it loads) does nothing
 * until the visitor actually goes there. The apps' bundles have no
 * prerendered page and no map; there, as for an address the map does not
 * know, nothing is fetched early.
 */
export const ROUTE_CHUNKS_ID = "p2party-route-chunks";

let chunkMap: Record<string, string[]> | null | undefined;
const asked = new Set<string>();

const readChunkMap = (): Record<string, string[]> | null => {
  if (chunkMap !== undefined) return chunkMap;
  try {
    const text = document.getElementById(ROUTE_CHUNKS_ID)?.textContent;
    chunkMap = text ? (JSON.parse(text) as Record<string, string[]>) : null;
  } catch {
    chunkMap = null;
  }
  return chunkMap;
};

/** The chunk addresses the page already has, from its own markup. */
const present = (href: string) =>
  [
    ...document.querySelectorAll<HTMLLinkElement | HTMLScriptElement>(
      'link[rel="modulepreload"], script[src]',
    ),
  ].some(
    (element) =>
      new URL(
        element instanceof HTMLLinkElement ? element.href : element.src,
        document.baseURI,
      ).pathname === href,
  );

/**
 * Fetch the chunks of the route at `path` that this page has not fetched or
 * asked for yet; returns how many were asked for. Each chunk is asked for at
 * most once per page, however often a link to it is pointed at.
 */
export const prefetchRoute = (path: string): number => {
  const map = readChunkMap();
  if (map === null) return 0;
  let added = 0;
  for (const page of pagesForPath(path))
    for (const href of map[page] ?? []) {
      if (asked.has(href)) continue;
      asked.add(href);
      if (present(href)) continue;
      const link = document.createElement("link");
      link.rel = "modulepreload";
      link.crossOrigin = "";
      link.href = href;
      document.head.append(link);
      added += 1;
    }
  return added;
};

/** The path a same-origin link names, or null for anything else. */
export const linkPath = (href: string): string | null => {
  try {
    const url = new URL(href, window.location.href);
    return url.origin === window.location.origin ? url.pathname : null;
  } catch {
    return null;
  }
};

/**
 * Where a visitor goes next from most pages: the rooms list and a room (one
 * layout and SDK between them) and the guides (one chunk for all of them).
 */
export const LIKELY_NEXT = ["/rooms", "/r", "/protocol"] as const;

interface Connection {
  saveData?: boolean;
  type?: string;
  effectiveType?: string;
}

/**
 * Whether the connection is one where fetching ahead costs the visitor
 * nothing they asked to save: never with Save-Data, never on a cellular
 * connection, and only when the browser says something about it (a reported
 * Wi-Fi or Ethernet link, or no reported type and a 4G-class link, which is
 * what desktop Chrome reports). Browsers that expose no connection
 * information get no idle fetching; pointing at a link still fetches.
 */
export const connectionAllowsIdleFetch = (
  connection: Connection | undefined,
): boolean => {
  if (connection === undefined || connection.saveData === true) return false;
  if (connection.type !== undefined)
    return connection.type === "wifi" || connection.type === "ethernet";
  return connection.effectiveType === "4g";
};

/**
 * Once the page is idle, fetch the likeliest next routes other than the one
 * the visitor is on, if the connection allows it.
 */
export const scheduleLikelyRoutes = (pathname: string) => {
  const connection = (navigator as Navigator & { connection?: Connection })
    .connection;
  if (!connectionAllowsIdleFetch(connection)) return;
  const here = routeOf(pathname);
  const run = () => {
    for (const next of LIKELY_NEXT) if (next !== here) prefetchRoute(next);
  };
  if (typeof window.requestIdleCallback === "function")
    window.requestIdleCallback(run, { timeout: 5000 });
  else window.setTimeout(run, 2000);
};
