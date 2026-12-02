import manifest from "./index.json";

export interface BlogPost {
  order: number;
  slug: string;
  /** The URL the host serves the post at, with its trailing slash. */
  href: string;
  title: string;
  description: string;
  date: string;
  updated?: string;
  commitAnchors: string[];
  author?: string;
  sdkVersion?: string;
}

export const blogSeries = manifest.series;

// The posts' metadata only: their text is HTML made at build time, one chunk
// per post (scripts/blogArticles.mjs), so the index and each post load none of
// the others'. The manifest names the route; links use the slashed URL the
// host answers directly, so following one does not cost a redirect.
export const blogPosts: BlogPost[] = manifest.posts.map((post) => ({
  ...post,
  href: `${post.href}/`,
}));

export const findBlogPost = (slug: string | undefined): BlogPost | undefined =>
  blogPosts.find((post) => post.slug === slug);
