/// <reference types="vite/client" />

/** Each field note's slug and its HTML, made by scripts/siteArticles.mjs. */
declare module "virtual:blog-articles" {
  const articles: Record<string, () => Promise<{ default: string }>>;
  export default articles;
}

declare module "*.md?guide" {
  const article: import("./lib/guideArticles").GuideArticle;
  export default article;
}
