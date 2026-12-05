import { pagesForPath } from "../pages/routeTable";

/**
 * Fetching a route's code before it is asked for.
 *
 * Every prerendered page carries, in an inert JSON element, the chunks each
 * page module needs (scripts/prerender.mjs writes it from the build manifest).
 * A link that is pointed at, focused or touched adds a modulepreload for each
 * chunk of its route. modulepreload fetches and compiles a module without
 * running it, so the room code does nothing until the visitor actually goes
 * there. The apps' bundles have no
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
