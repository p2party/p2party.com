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

/** The Vite plugin behind `virtual:blog-articles`. */
export function blogArticles(options: { native: boolean }): Plugin;
