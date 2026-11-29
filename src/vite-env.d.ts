/// <reference types="vite/client" />

/** Each field note's slug and its HTML, made by scripts/blogArticles.mjs. */
declare module "virtual:blog-articles" {
  const articles: Record<string, () => Promise<{ default: string }>>;
  export default articles;
}
