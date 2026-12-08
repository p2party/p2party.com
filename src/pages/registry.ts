import { lazy } from "react";
import { articleAt, loadArticle } from "../lib/guideArticles";

import { pagesForPath, routeOf, type GuidePage } from "./routeTable";

import type { ComponentType } from "react";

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
export interface RoutePages {
  Transfer: ComponentType;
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
}

export type PageKey = keyof RoutePages;

export const loaders: {
  [K in PageKey]: () => Promise<{ default: RoutePages[K] }>;
} = {
  Transfer: () => import("./transfer"),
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
};

/**
 * The source module each loader above imports, as Vite's build manifest
 * names it. The prerenderer looks a route's pages up here to preload their
 * chunks; tests/builtAssets.test.ts checks each entry against its loader.
 */
export const PAGE_MODULES: { [K in PageKey]: string } = {
  Transfer: "src/pages/transfer.tsx",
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
