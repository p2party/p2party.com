import { lazy } from "react";
import { articleAt, loadArticle } from "../lib/guideArticles";

import type { ComponentType, ReactNode } from "react";

/**
 * One place that knows which module backs which route.
 *
 * The route table has to be renderable three ways: eagerly on the server (a
 * lazy component cannot resolve inside renderToString, it just renders its
 * fallback), lazily on the client so each page is still its own chunk, and --
 * for the route the visitor actually landed on -- already resolved, because
 * hydrating a Suspense boundary whose content is not ready makes React throw
 * the server's markup away and render the fallback. That last case is the
 * whole point of prerendering, so it is the one that must not be got wrong.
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

export interface RoutePages {
  Home: ComponentType;
  Rooms: ComponentType;
  Chat: ComponentType;
  TOS: ComponentType;
  Privacy: ComponentType;
  SessionLab: ComponentType;
  BlindChat: ComponentType<{ demo?: boolean }>;
  Guide: ComponentType<{ page: GuidePage }>;
  Explorer: ComponentType<{ page: "overview" | "testnet" | "mainnet" }>;
  Blog: ComponentType;
  BlogPost: ComponentType;
  NotFound: ComponentType;
  ChatLayout: ComponentType;
  RoomProviders: ComponentType<{ children: ReactNode }>;
}

export type PageKey = keyof RoutePages;

export const loaders: {
  [K in PageKey]: () => Promise<{ default: RoutePages[K] }>;
} = {
  Home: () => import("./home"),
  Rooms: () => import("./rooms"),
  Chat: () => import("./chat"),
  TOS: () => import("./tos"),
  Privacy: () => import("./privacy"),
  BlindChat: () => import("./blind-chat"),
  SessionLab: () => import("./session-lab"),
  Guide: () => import("./guide"),
  Explorer: () => import("./explorer"),
  Blog: () => import("./blog"),
  BlogPost: () => import("./blog-post"),
  NotFound: () => import("./not-found"),
  ChatLayout: () => import("../components/custom/ChatLayout"),
  RoomProviders: () => import("../components/custom/RoomProviders"),
};

/**
 * The source module each loader above imports, as Vite's build manifest
 * names it. The prerenderer looks a route's pages up here to preload their
 * chunks; tests/builtAssets.test.ts checks each entry against its loader.
 */
export const PAGE_MODULES: { [K in PageKey]: string } = {
  Home: "src/pages/home.tsx",
  Rooms: "src/pages/rooms.tsx",
  Chat: "src/pages/chat.tsx",
  TOS: "src/pages/tos.tsx",
  Privacy: "src/pages/privacy.tsx",
  BlindChat: "src/pages/blind-chat.tsx",
  SessionLab: "src/pages/session-lab.tsx",
  Guide: "src/pages/guide.tsx",
  Explorer: "src/pages/explorer.tsx",
  Blog: "src/pages/blog.tsx",
  BlogPost: "src/pages/blog-post.tsx",
  NotFound: "src/pages/not-found.tsx",
  ChatLayout: "src/components/custom/ChatLayout.tsx",
  RoomProviders: "src/components/custom/RoomProviders.tsx",
};

const KEYS = Object.keys(loaders) as PageKey[];

export const lazyPages: RoutePages = Object.fromEntries(
  // The cast is at the boundary of a map whose value type varies per key;
  // RoutePages above is the checked shape everything else uses.
  KEYS.map((key) => [
    key,
    lazy(loaders[key] as () => Promise<{ default: ComponentType }>),
  ]),
) as unknown as RoutePages;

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
  if (pathname === "/blog") return ["Blog"];
  if (pathname === "/privacy-policy") return ["Privacy"];
  if (pathname === "/terms-of-service") return ["TOS"];
  if (pathname === "/blind-chat" || pathname === "/blind-chat/demo")
    return ["BlindChat"];
  if (pathname === "/session-lab") return ["SessionLab"];
  if (pathname === "/rooms") return ["RoomProviders", "ChatLayout", "Rooms"];
  if (pathname === "/r") return ["RoomProviders", "ChatLayout", "Chat"];
  // Unknown paths render the not-found page, same as the route table's
  // catch-all.
  return ["NotFound"];
};

/** Resolve the given pages, leaving every other route lazy. */
export const resolvePages = async (path: string): Promise<RoutePages> => {
  const keys = pagesForPath(path);
  const article = articleAt(routeOf(path));
  const [resolved] = await Promise.all([
    Promise.all(
      keys.map(async (key) => [key, (await loaders[key]()).default] as const),
    ),
    article && loadArticle(article),
  ]);
  return { ...lazyPages, ...Object.fromEntries(resolved) } as RoutePages;
};
