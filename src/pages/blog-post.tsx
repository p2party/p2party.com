import { useEffect, type CSSProperties } from "react";
import { useParams } from "react-router";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import { walletDocumentHref } from "../lib/walletRestore";
import remarkGfm from "remark-gfm";

import { Link } from "../components/link";
import { blogPosts, blogSeries, findBlogPost } from "../content/blog";
import {
  renderedDiagram,
  type RenderedDiagram,
} from "../content/blog/diagrams";
import { diagramTitle } from "../lib/diagramSource";
import { useNotFoundHead } from "../hooks/useNotFoundHead";
import { NOT_FOUND_VIEW } from "../lib/prerenderedRoute";

/**
 * react-markdown gives each custom component its syntax-tree `node`. It is not
 * a DOM attribute: spread onto an element, it renders as node="[object Object]".
 */
const withoutNode = <T extends { node?: unknown }>(
  props: T,
): Omit<T, "node"> => {
  const attributes = { ...props };
  delete attributes.node;
  return attributes;
};

/**
 * A diagram rendered ahead of time, inlined so it takes the page's colours and
 * type. It keeps its own width and scrolls inside its box on a narrow screen;
 * its title is the caption, and its source is one click away.
 *
 * The markup is first-party: an SVG committed beside the posts, written by
 * scripts/renderDiagrams.mjs with Mermaid's strict security level, and checked
 * by tests/blogDiagrams.test.ts to carry no script or event handler.
 */
const Diagram = ({
  source,
  diagram: { svg, width },
}: {
  source: string;
  diagram: RenderedDiagram;
}) => (
  <figure
    className='blog-diagram'
    style={{ "--diagram-width": `${width}px` } as CSSProperties}
  >
    {/* Shown by the stylesheet only while the diagram is wider than its box,
        above it, so a reader sees it before the cut-off edge. */}
    <p className='blog-diagram-hint' aria-hidden='true'>
      Scroll sideways for more →
    </p>
    <div
      className='blog-diagram-canvas'
      dangerouslySetInnerHTML={{ __html: svg }}
    />
    <figcaption>{diagramTitle(source)}</figcaption>
    <details>
      <summary>Diagram source</summary>
      <pre>
        <code>{source.trimEnd()}</code>
      </pre>
    </details>
  </figure>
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
  const sdkVersion = post.sdkVersion ?? "0.14.10";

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
        </p>
      </header>

      <div className='site-reading-grid'>
        <article className='site-paper site-article-column blog-prose'>
          <ReactMarkdown
            urlTransform={(url) => walletDocumentHref(defaultUrlTransform(url))}
            remarkPlugins={[remarkGfm]}
            components={{
              a: ({ href = "", children, ...props }) => {
                // These IDs describe the original development history, which
                // is retained privately and is not a public GitHub reference.
                if (
                  post.date < "2026-09-09" &&
                  /^https:\/\/github\.com\/p2party\/p2party-js\/commit\/[0-9a-f]{7,40}$/u.test(
                    href,
                  )
                )
                  return <span>{children}</span>;
                const external = /^https?:\/\//u.test(href);
                return (
                  <a
                    {...withoutNode(props)}
                    href={href}
                    {...(external
                      ? { target: "_blank", rel: "noopener noreferrer" }
                      : {})}
                  >
                    {children}
                  </a>
                );
              },
              pre: ({ children, ...props }) => {
                // A ```mermaid block is shown as the SVG rendered from it.
                const code = props.node?.children[0];
                const source =
                  code?.type === "element" &&
                  code.tagName === "code" &&
                  String(code.properties.className) === "language-mermaid" &&
                  code.children[0]?.type === "text"
                    ? code.children[0].value
                    : undefined;
                const diagram =
                  source === undefined ? undefined : renderedDiagram(source);
                if (source !== undefined && diagram !== undefined)
                  return <Diagram source={source} diagram={diagram} />;
                return <pre {...withoutNode(props)}>{children}</pre>;
              },
            }}
          >
            {post.markdown}
          </ReactMarkdown>
        </article>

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
            <li>
              <a
                href={`https://github.com/p2party/p2party-js/tree/v${sdkVersion}`}
                target='_blank'
                rel='noopener noreferrer'
              >
                SDK {sdkVersion} source ↗
              </a>
            </li>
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
