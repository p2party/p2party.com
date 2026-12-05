import type { GuidePage } from "../pages/routeTable";

export interface GuideArticle {
  sections: { id: string; title: string }[];
  pieces: ({ html: string } | { part: string })[];
}

const sources = {
  protocol: () => import("../content/protocol.md?guide"),
  roadmap: () => import("../content/roadmap.md?guide"),
  whitepaper: () => import("../content/whitepaper.md?guide"),
  developers: () => import("../content/developers.md?guide"),
  security: () => import("../content/security.md?guide"),
  "self-hosting": () => import("../content/self-hosting.md?guide"),
  about: () => import("../content/about.md?guide"),
  changelog: () => import("../content/changelog.md?guide"),
  token: () => import("../content/token.md?guide"),
  "wallet/help": () => import("../content/wallet.md?guide"),
} satisfies Record<GuidePage, () => Promise<{ default: GuideArticle }>>;

const loaded = new Map<GuidePage, Promise<GuideArticle>>();
export function loadArticle(page: GuidePage): Promise<GuideArticle> {
  const existing = loaded.get(page);
  if (existing) return existing;
  const article = sources[page]()
    .then((module) => module.default)
    .catch((error: unknown) => {
      loaded.delete(page);
      throw error;
    });
  loaded.set(page, article);
  return article;
}

export function articleAt(route: string): GuidePage | undefined {
  const name = route.slice(1);
  return Object.hasOwn(sources, name) ? (name as GuidePage) : undefined;
}
