// ============================================================================
// Where the blog's Mermaid diagrams are and which SVG belongs to which.
//
// Shared by scripts/renderDiagrams.mjs, which writes the SVGs, and by the
// tests that fail when a diagram has no SVG or an SVG of different source.
// ============================================================================
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export const BLOG_DIRECTORY = new URL("../src/content/blog/", import.meta.url);
export const DIAGRAM_DIRECTORY = new URL("diagrams/", BLOG_DIRECTORY);

const manifest = JSON.parse(
  readFileSync(new URL("index.json", BLOG_DIRECTORY), "utf8"),
);

/**
 * The widest a diagram may be laid out. At 1440px the article column leaves
 * 634px inside a diagram's box, and the page shrinks a diagram to no less than
 * 80% of its own width (.blog-diagram-canvas in src/index.css), so anything
 * wider would have to scroll on a desktop screen.
 */
export const MAX_DIAGRAM_WIDTH = Math.floor(634 / 0.8);

/** The width an SVG written by renderDiagrams.mjs was laid out at. */
export const storedWidth = (svg) =>
  Number(/^<svg\b[^>]*\sstyle="--diagram-width: ([0-9]+)px"/u.exec(svg)?.[1]);

/** Every fenced Mermaid block in a Markdown document, in order. */
export const mermaidBlocks = (markdown) =>
  [...markdown.matchAll(/^```mermaid[ \t]*\n([\s\S]*?)\n```[ \t]*$/gmu)].map(
    ([, source]) => source,
  );

/** Match the source block to its rendered asset during prerendering. */
export const diagramHash = (source) =>
  createHash("sha512").update(source.trimEnd(), "utf8").digest("hex");

export const diagramTitle = (source) =>
  /^[ \t]*accTitle[ \t]*:[ \t]*(.+?)[ \t]*$/mu.exec(source)?.[1];

/** The hash an SVG written by renderDiagrams.mjs was made from. */
export const storedHash = (svg) =>
  /^<svg\b[^>]*\sdata-source-sha512="([0-9a-f]{128})"/u.exec(svg)?.[1];

/** Every diagram in the blog, with the file its SVG lives in. */
export const diagrams = () =>
  manifest.posts.flatMap((post) =>
    mermaidBlocks(readFileSync(new URL(post.file, BLOG_DIRECTORY), "utf8")).map(
      (source, index) => ({
        post,
        source,
        hash: diagramHash(source),
        title: diagramTitle(source),
        // The post's file name and the block's position: stable, readable, and
        // unique within the directory.
        file: `${post.file.replace(/\.md$/u, "")}-${index + 1}.svg`,
      }),
    ),
  );
