import { use, useEffect } from "react";
import { useParams } from "react-router";
import articles from "virtual:blog-articles";

import { Link } from "../components/link";
import { blogPosts, blogSeries, findBlogPost } from "../content/blog";
import { useNotFoundHead } from "../hooks/useNotFoundHead";
import { NOT_FOUND_VIEW } from "../lib/prerenderedRoute";

/**
 * Each post's body is HTML rendered when the site was built
 * (scripts/siteArticles.mjs), one chunk per post. The page never parses
 * Markdown and never downloads another post's text or diagrams.
 */
const loading = new Map<string, Promise<string>>();
const articleHtml = (slug: string): Promise<string> => {
  let html = loading.get(slug);
  if (html === undefined) {
    const load = articles[slug];
    html =
      load === undefined ? Promise.resolve("") : load().then((m) => m.default);
    loading.set(slug, html);
  }
  return html;
};

/**
 * The prerendered page already shows the post it was rendered for: that
 * markup is the post's HTML, so hydrating it downloads nothing. A post reached
 * by a link loads its chunk; until it arrives the navigation, a transition,
 * keeps the page it came from on screen.
 */
const useArticleHtml = (slug: string): string => {
  const shown =
    typeof document === "undefined"
      ? undefined
      : document.querySelector(`article[data-blog-article="${slug}"]`)
          ?.innerHTML;
  return shown ?? use(articleHtml(slug));
};

const ArticleBody = ({ slug }: { slug: string }) => (
  <article
    className='site-paper site-article-column blog-prose'
    data-blog-article={slug}
    // First-party HTML, rendered at build time from the committed posts by
    // react-markdown, which escapes any HTML in them, with the committed
    // diagrams that tests/blogDiagrams.test.ts checks.
    dangerouslySetInnerHTML={{ __html: useArticleHtml(slug) }}
  />
);

const BlogPostPage = () => {
  const { slug } = useParams();
  const post = findBlogPost(slug);
  useNotFoundHead(post ? null : "Field note not found · p2party");

  useEffect(() => {
    if (!post) return;
    const previousTitle = document.title;
    document.title = `${post.title} · p2party`;
    return () => {
      document.title = previousTitle;
    };
  }, [post]);

  if (!post)
    return (
      <main className='site-reading' {...{ [NOT_FOUND_VIEW]: "" }}>
        <header className='site-reading-header'>
          <h1 className='site-title'>Field note not found</h1>
          <p className='site-intro'>
            Browse the series to find the article you need.
          </p>
        </header>
        <Link href='/blog/' className='ex-text-button'>
          ← All field notes
        </Link>
      </main>
    );

  const previous = blogPosts[post.order - 2];
  const next = blogPosts[post.order];
  const sdkVersion =
    post.sdkVersion ?? (post.commitAnchors.length ? "0.14.10" : undefined);

  return (
    <main className='site-reading'>
      <header className='site-reading-header'>
        <Link href='/blog/' className='site-back'>
          ← Field notes
        </Link>
        <h1 className='site-title'>{post.title}</h1>
        <p className='site-intro'>{post.description}</p>
        <p className='site-meta'>
          {post.author ?? blogSeries.author.name} ·{" "}
          <time dateTime={post.date}>{post.date}</time>
          {post.updated && (
            <>
              {" "}
              · Updated <time dateTime={post.updated}>{post.updated}</time>
            </>
          )}
        </p>
      </header>

      <div className='site-reading-grid'>
        <ArticleBody slug={post.slug} />

        <aside className='site-contents'>
          <h2>
            {post.commitAnchors.length > 0
              ? "Historical development IDs"
              : "Release references"}
          </h2>
          {post.commitAnchors.length > 0 && (
            <>
              <ul className='site-reference-ids'>
                {post.commitAnchors.map((commit) => (
                  <li key={commit}>
                    <code>{commit}</code>
                  </li>
                ))}
              </ul>
              <p className='site-reference-note'>
                These IDs refer to the original development history. The links
                below point to the public release sources.
              </p>
            </>
          )}
          <ul className='mt-3'>
            {sdkVersion && (
              <li>
                <a
                  href={`https://github.com/p2party/p2party-js/tree/v${sdkVersion}`}
                  target='_blank'
                  rel='noopener noreferrer'
                >
                  SDK {sdkVersion} source ↗
                </a>
              </li>
            )}
            <li>
              <a href='/privacy-policy/'>Service privacy policy</a>
            </li>
          </ul>
        </aside>
      </div>

      <nav aria-label='Series pagination' className='site-pagination'>
        {previous ? (
          <Link href={previous.href} className='site-paper'>
            <span className='block font-mono text-xs text-zinc-500 dark:text-zinc-400'>
              ← Previous field note
            </span>
            <span className='mt-2 block font-bold'>{previous.title}</span>
          </Link>
        ) : (
          <span />
        )}
        {next ? (
          <Link href={next.href} className='site-paper'>
            <span className='block font-mono text-xs text-zinc-500 dark:text-zinc-400'>
              Next field note →
            </span>
            <span className='mt-2 block font-bold'>{next.title}</span>
          </Link>
        ) : (
          <span />
        )}
      </nav>
    </main>
  );
};

export default BlogPostPage;
