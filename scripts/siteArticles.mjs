// ============================================================================
// Field notes and public guides as HTML, made when the site is built.
//
// A post's page used to download the Markdown engine, every post's text and
// every post's diagrams, then parse its own Markdown again to hydrate prose
// that was already in the page. Each post is rendered here instead, once, with
// the same Markdown pipeline the page used, and reaches the page as a string:
// the prerendered page shows it and keeps it, and a visit that arrives by a
// link loads that post's string alone. src/pages/blog-post.tsx reads it.
// ============================================================================
import { readFileSync, readdirSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import remarkGfm from "remark-gfm";
import { guideHeadingId } from "../src/lib/guideHeadingId.ts";
import { documentHref } from "../src/lib/nativeShell.ts";
import { externalLinkAttributes } from "../src/lib/externalLink.ts";
import { withReleaseValues } from "../src/lib/releases.ts";

import {
  BLOG_DIRECTORY,
  DIAGRAM_DIRECTORY,
  diagramHash,
  diagramTitle,
  storedHash,
  storedWidth,
} from "./diagrams.mjs";

const manifest = () =>
  JSON.parse(readFileSync(new URL("index.json", BLOG_DIRECTORY), "utf8"));

const stripFrontmatter = (markdown) => {
  const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n/u.exec(markdown);
  if (!match) throw new Error("Blog post is missing YAML frontmatter");
  return markdown.slice(match[0].length);
};

/** Every SVG renderDiagrams.mjs wrote, by the hash of its Mermaid source. */
const renderedDiagrams = () =>
  new Map(
    readdirSync(DIAGRAM_DIRECTORY)
      .filter((name) => name.endsWith(".svg"))
      .flatMap((name) => {
        const svg = readFileSync(new URL(name, DIAGRAM_DIRECTORY), "utf8");
        const hash = storedHash(svg);
        const width = storedWidth(svg);
        return hash && width > 0 ? [[hash, { svg, width }]] : [];
      }),
  );

const renderMarkdown = (markdown, native, components) =>
  renderToStaticMarkup(
    h(ReactMarkdown, {
      remarkPlugins: [remarkGfm],
      urlTransform: (url) => documentHref(defaultUrlTransform(url), native),
      components: { a: articleLink, ...components },
      children: markdown,
    }),
  );

/** react-markdown's syntax-tree `node` is not a DOM attribute. */
const withoutNode = ({ node: _node, ...attributes }) => attributes;

const articleLink = ({ href = "", children, ...props }) =>
  h(
    "a",
    { ...withoutNode(props), href, ...externalLinkAttributes(href) },
    children,
  );

const headingText = (node) =>
  node.type === "text"
    ? node.value
    : (node.children ?? []).map(headingText).join("");

/**
 * A diagram rendered ahead of time, inlined so it takes the page's colours and
 * type. It keeps its own width and scrolls inside its box on a narrow screen;
 * its title is the caption, and its source is one click away. The markup is
 * first-party: an SVG committed beside the posts, written with Mermaid's strict
 * security level and checked by tests/blogDiagrams.test.ts.
 */
const diagram = (source, { svg, width }) =>
  h(
    "figure",
    { className: "blog-diagram", style: { "--diagram-width": `${width}px` } },
    // Shown by the stylesheet only while the diagram is wider than its box,
    // above it, so a reader sees it before the cut-off edge.
    h(
      "p",
      { className: "blog-diagram-hint", "aria-hidden": "true" },
      "Scroll sideways for more →",
    ),
    h("div", {
      className: "blog-diagram-canvas",
      dangerouslySetInnerHTML: { __html: svg },
    }),
    h("figcaption", { "aria-hidden": "true" }, diagramTitle(source)),
    h(
      "details",
      null,
      h("summary", null, "Diagram source"),
      h("pre", null, h("code", null, source.trimEnd())),
    ),
  );

/** The post's article body, as HTML. */
export const renderBlogArticle = (post, { native = false } = {}) => {
  const markdown = stripFrontmatter(
    readFileSync(new URL(post.file, BLOG_DIRECTORY), "utf8"),
  );
  const diagrams = renderedDiagrams();
  const headingIds = new Set();
  const heading = ({ node, children }) => {
    const base =
      headingText(node)
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, "-")
        .replace(/^-|-$/g, "") || "section";
    let id = base;
    for (let suffix = 2; headingIds.has(id); suffix++) id = base + "-" + suffix;
    headingIds.add(id);
    return h(node.tagName, { id }, children);
  };
  return renderMarkdown(markdown, native, {
    h2: heading,
    h3: heading,
    a: ({ href = "", children, ...props }) => {
      // These IDs describe the original development history, which is
      // retained privately and is not a public GitHub reference.
      if (
        post.date < "2026-09-09" &&
        /^https:\/\/github\.com\/p2party\/p2party-js\/commit\/[0-9a-f]{7,40}$/u.test(
          href,
        )
      )
        return h("span", null, children);
      return articleLink({ href, children, ...props });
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
      const rendered =
        source === undefined ? undefined : diagrams.get(diagramHash(source));
      if (source !== undefined && rendered !== undefined)
        return diagram(source, rendered);
      return h("pre", withoutNode(props), children);
    },
  });
};

// Named parts remain live React controls. The surrounding prose and its
// table of contents come from the same parsed headings.
const renderGuide = (file, native) => {
  const sections = [];
  const components = {
    h2: ({ node, children }) => {
      const title = headingText(node);
      const id = guideHeadingId(title);
      sections.push({ id, title });
      return h("h2", { id }, children);
    },
    ...(file.endsWith("/security.md") && {
      table: ({ children }) => h("table", { role: "table" }, children),
    }),
  };
  const pieces = withReleaseValues(readFileSync(file, "utf8"))
    .split(/^\{\{part:([a-z-]+)\}\}$/mu)
    .map((text, index) =>
      index % 2
        ? { part: text }
        : { html: renderMarkdown(text, native, components) },
    )
    .filter((piece) => piece.part || piece.html);
  return { sections, pieces };
};

const LIST = "virtual:blog-articles";
const ONE = "virtual:blog-article/";

/**
 * `virtual:blog-articles` exports, for each post's slug, a function that
 * imports `virtual:blog-article/<slug>`, whose default export is that post's
 * HTML: one small chunk per post. `native` renders links as the apps need.
 */
export const siteArticles = ({ native }) => ({
  name: "site-articles",
  enforce: "pre",
  resolveId(id) {
    if (id === LIST || id.startsWith(ONE))
      return { id: `\0${id}`, moduleSideEffects: false };
    return undefined;
  },
  load(id) {
    if (id.endsWith(".md?guide")) {
      const file = id.slice(0, -"?guide".length);
      this.addWatchFile(file);
      return `export default ${JSON.stringify(renderGuide(file, native))};`;
    }
    if (id === `\0${LIST}`) {
      const posts = manifest().posts;
      for (const post of posts) this.addWatchFile(fileURLToPathname(post));
      return `export default {${posts
        .map(
          (post) =>
            `${JSON.stringify(post.slug)}: () => import(${JSON.stringify(ONE + post.slug)})`,
        )
        .join(",")}};`;
    }
    if (!id.startsWith(`\0${ONE}`)) return undefined;
    const slug = id.slice(`\0${ONE}`.length);
    const post = manifest().posts.find((entry) => entry.slug === slug);
    if (post === undefined) throw new Error(`No field note ${slug}`);
    this.addWatchFile(fileURLToPathname(post));
    return `export default ${JSON.stringify(renderBlogArticle(post, { native }))};`;
  },
});

const fileURLToPathname = (post) =>
  decodeURIComponent(new URL(post.file, BLOG_DIRECTORY).pathname);
