import type { GuidePage } from "../pages/registry";

export type ArticlePage = Exclude<GuidePage, "wallet/help">;

const sources = {
  protocol: () => import("../content/protocol.md?raw"),
  roadmap: () => import("../content/roadmap.md?raw"),
  whitepaper: () => import("../content/whitepaper.md?raw"),
  developers: () => import("../content/developers.md?raw"),
  security: () => import("../content/security.md?raw"),
  "self-hosting": () => import("../content/self-hosting.md?raw"),
  about: () => import("../content/about.md?raw"),
  changelog: () => import("../content/changelog.md?raw"),
  token: () => import("../content/token.md?raw"),
} satisfies Record<ArticlePage, () => Promise<{ default: string }>>;

const loaded = new Map<ArticlePage, Promise<string>>();
export function loadArticle(page: ArticlePage): Promise<string> {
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

export function articleAt(route: string): ArticlePage | undefined {
  const name = route.slice(1);
  return Object.hasOwn(sources, name) ? (name as ArticlePage) : undefined;
}
