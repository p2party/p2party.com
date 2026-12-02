import type { Plugin } from "vite";

export interface BlogPostEntry {
  slug: string;
  file: string;
  date: string;
}

/** The post's article body as HTML; `native` renders links as the apps need. */
export function renderBlogArticle(
  post: BlogPostEntry,
  options?: { native?: boolean },
): string;

/** Build the HTML for field notes and guides from their Markdown. */
export function siteArticles(options: { native: boolean }): Plugin;
