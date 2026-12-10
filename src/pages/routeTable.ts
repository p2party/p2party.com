import type { PageKey } from "./registry";
import guides from "../content/guides.json" with { type: "json" };

export const ROOM_PATH = "/r/";

export const IDENTITY_ACTIONS = [
  {
    action: "backup",
    hash: "#chat-identity",
    label: "Create or back up account",
  },
  {
    action: "restore",
    hash: "#restore-room-identity",
    label: "Restore account",
  },
] as const;
export type IdentityAction = (typeof IDENTITY_ACTIONS)[number]["action"];
export const identityAction = (hash: string) =>
  IDENTITY_ACTIONS.find((entry) => entry.hash === hash)?.action;

export type GuidePage = Exclude<keyof typeof guides, "wallet">;
export const GUIDE_PAGES = (
  Object.keys(guides) as (keyof typeof guides)[]
).filter((page): page is GuidePage => page !== "wallet");

/**
 * Which pages an address shows, with no page's code attached. The registry
 * (pages/registry) knows how to load each page; a link only needs to know
 * which pages a path names, to fetch their code ahead, and so does anything
 * else that must not carry every page with it.
 */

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

export const isRoomPath = (pathname: string) =>
  routeOf(pathname) === routeOf(ROOM_PATH);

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
  if (pathname === "/blog") return ["Blog"];
  if (pathname === "/privacy-policy") return ["Privacy"];
  if (pathname === "/terms-of-service") return ["TOS"];
  if (pathname === "/blind-chat" || pathname === "/blind-chat/demo")
    return ["BlindChat"];
  if (pathname === "/session-lab") return ["SessionLab"];
  if (isRoomPath(pathname)) return ["ChatLayout", "Chat"];
  // Unknown paths render the not-found page, same as the route table's
  // catch-all.
  return ["NotFound"];
};
