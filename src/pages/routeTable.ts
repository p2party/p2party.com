import type { PageKey } from "./registry";

/**
 * Which pages an address shows, with no page's code attached. The registry
 * (pages/registry) knows how to load each page; a link only needs to know
 * which pages a path names, to fetch their code ahead, and so does anything
 * else that must not carry every page with it.
 */

/**
 * The Markdown guides, each at /<name>/ and described in
 * src/content/guides.json. The route table and pagesForPath both read this
 * list; scripts/siteRoutes.mjs reads guides.json, and a test checks the two
 * name the same pages.
 */
export const GUIDE_PAGES = [
  "protocol",
  "roadmap",
  "whitepaper",
  "developers",
  "security",
  "self-hosting",
  "about",
  "changelog",
  "token",
  "wallet/help",
] as const;
export type GuidePage = (typeof GUIDE_PAGES)[number];

/**
 * The address of the directory a path names. The bucket serves
 * dist/protocol/index.html at /protocol/ and also at /protocol/index.html; the
 * route table knows only the first, so the second is shown to it as the first.
 */
export const directoryAddress = (pathname: string) =>
  pathname.replace(/(^|\/)index\.html$/u, "$1");

/** The route an address names; the host's trailing slash is not part of it. */
export const routeOf = (pathname: string) => {
  const directory = directoryAddress(pathname);
  return directory.length > 1 ? directory.replace(/\/+$/u, "") : directory;
};

/**
 * The pages a given path renders, so the client can resolve exactly those
 * before hydrating and no more. The room routes render a layout around their
 * page, hence more than one.
 */
export const pagesForPath = (rawPathname: string): PageKey[] => {
  // Trailing slashes are the host's business, not the route table's: a static
  // host serving /blog/ made this match the /blog/ prefix and resolve the post
  // page for the index, so the wrong chunk was fetched and the right one was
  // still lazy at hydration.
  const pathname = routeOf(rawPathname);
  if (pathname === "/" || pathname === "") return ["Home"];
  if (pathname.startsWith("/blog/")) return ["BlogPost"];
  if (GUIDE_PAGES.some((page) => pathname === `/${page}`)) return ["Guide"];
  if (
    ["/explorer", "/explorer/testnet", "/explorer/mainnet"].includes(pathname)
  )
    return ["Explorer"];
  if (pathname === "/transfer") return ["Transfer"];
  if (pathname === "/blog") return ["Blog"];
  if (pathname === "/privacy-policy") return ["Privacy"];
  if (pathname === "/terms-of-service") return ["TOS"];
  if (pathname === "/blind-chat" || pathname === "/blind-chat/demo")
    return ["BlindChat"];
  if (pathname === "/session-lab") return ["SessionLab"];
  if (pathname === "/rooms") return ["ChatLayout", "Rooms"];
  if (pathname === "/r") return ["ChatLayout", "Chat"];
  // Unknown paths render the not-found page, same as the route table's
  // catch-all.
  return ["NotFound"];
};
