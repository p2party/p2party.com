#!/usr/bin/env node
// ============================================================================
// Render the blog's Mermaid diagrams to SVG, ahead of time.
//
//   node scripts/renderDiagrams.mjs
//
// Run it after adding or editing a ```mermaid block. Each SVG is written to
// src/content/blog/diagrams/ beside the posts and committed; the prerenderer
// inlines it, so no Mermaid code ships to the browser and nothing renders at
// view time. tests/blogDiagrams.test.ts fails until the SVGs match the source.
//
// Mermaid needs a real layout engine to measure text, so it runs in headless
// Chromium through Playwright. Its colours are set to placeholders and then
// replaced with the site's CSS variables (see .blog-diagram in src/index.css),
// so a diagram follows the page's light and dark palettes.
// ============================================================================
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

import { DIAGRAM_DIRECTORY, diagrams } from "./diagrams.mjs";

const MERMAID = fileURLToPath(
  new URL("../node_modules/mermaid/dist/mermaid.min.js", import.meta.url),
);

// The site's sans stack (--font-sans in src/index.css). Text is measured with
// it here and drawn with it in the page.
const FONT = 'system-ui, "Helvetica Neue", Helvetica, Arial, sans-serif';

// Placeholder colours no theme would produce, each standing for one variable.
const PLACEHOLDERS = {
  "#010203": "var(--diagram-ink)",
  "#fefdfc": "var(--diagram-paper)",
  "#040506": "var(--diagram-muted)",
  "#070809": "var(--diagram-accent)",
  "#0a0b0c": "var(--diagram-note)",
  "#0d0e0f": "var(--diagram-surface)",
};
const [INK, PAPER, MUTED, ACCENT, NOTE, SURFACE] = Object.keys(PLACEHOLDERS);

const configuration = {
  startOnLoad: false,
  securityLevel: "strict",
  theme: "base",
  look: "classic",
  fontFamily: FONT,
  htmlLabels: false,
  flowchart: { htmlLabels: false, useMaxWidth: false, padding: 14 },
  sequence: { useMaxWidth: false, mirrorActors: false },
  // Mermaid scopes this to the diagram's id, so it outranks its defaults: the
  // site's 2px borders, and label backgrounds solid enough to read over a line.
  themeCSS: [
    ".node rect, .node polygon, .node path, .node circle, .actor, .note { stroke-width: 2px; }",
    ".edgeLabel rect { opacity: 1; }",
  ].join("\n"),
  themeVariables: {
    fontFamily: FONT,
    fontSize: "15px",
    background: PAPER,
    textColor: INK,
    titleColor: INK,
    lineColor: INK,
    primaryColor: PAPER,
    primaryTextColor: INK,
    primaryBorderColor: INK,
    mainBkg: PAPER,
    nodeBorder: INK,
    nodeTextColor: INK,
    secondaryColor: NOTE,
    secondaryTextColor: INK,
    secondaryBorderColor: ACCENT,
    tertiaryColor: SURFACE,
    tertiaryTextColor: INK,
    tertiaryBorderColor: MUTED,
    clusterBkg: SURFACE,
    clusterBorder: MUTED,
    edgeLabelBackground: PAPER,
    noteBkgColor: NOTE,
    noteBorderColor: ACCENT,
    noteTextColor: INK,
    actorBkg: PAPER,
    actorBorder: INK,
    actorTextColor: INK,
    actorLineColor: MUTED,
    signalColor: INK,
    signalTextColor: INK,
    labelBoxBkgColor: PAPER,
    labelBoxBorderColor: INK,
    labelTextColor: INK,
    loopTextColor: INK,
    activationBkgColor: NOTE,
    activationBorderColor: INK,
    sequenceNumberColor: PAPER,
  },
};

const escapeAttribute = (value) =>
  value.replace(/&/gu, "&amp;").replace(/"/gu, "&quot;");

/** Placeholders become variables; the root is labelled and carries its hash. */
const finish = (svg, { hash }) => {
  let result = svg;
  for (const [placeholder, variable] of Object.entries(PLACEHOLDERS))
    result = result.replaceAll(placeholder, variable);
  // Mermaid mixes the edge-label background with transparency itself.
  result = result.replace(
    /rgba\(254, ?253, ?252, ?([0-9.]+)\)/gu,
    (_, alpha) =>
      `color-mix(in srgb, var(--diagram-paper) ${Math.round(Number(alpha) * 100)}%, transparent)`,
  );
  return result.replace(/^<svg\b([^>]*)>/u, (_, attributes) => {
    const width = /\swidth="([0-9.]+)"/u.exec(attributes)?.[1];
    if (width === undefined) throw new Error("Mermaid gave the SVG no width");
    const kept = attributes
      .replace(/\s(?:role|aria-roledescription|style)="[^"]*"/gu, "")
      .trim();
    // One image with one name: its <title>, which Mermaid points
    // aria-labelledby at. The diagram's text stays in the DOM for search.
    // The natural width lets the page's CSS bound how far it may shrink.
    return `<svg ${kept} role="img" style="--diagram-width: ${Math.ceil(Number(width))}px" data-source-sha256="${escapeAttribute(hash)}">`;
  });
};

const all = diagrams();
for (const diagram of all)
  if (!diagram.title)
    throw new Error(
      `${diagram.file}: add an accTitle line; it is the diagram's caption and text alternative`,
    );

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent("<!doctype html><html><body></body></html>");
  await page.addScriptTag({ path: MERMAID });
  const rendered = await page.evaluate(
    async ({ configuration, jobs }) => {
      const { mermaid } = window;
      mermaid.initialize(configuration);
      const results = [];
      for (const { id, source } of jobs)
        results.push((await mermaid.render(id, source)).svg);
      return results;
    },
    {
      configuration,
      jobs: all.map((diagram) => ({
        id: `diagram-${diagram.file.replace(/\.svg$/u, "")}`,
        source: diagram.source,
      })),
    },
  );

  await mkdir(DIAGRAM_DIRECTORY, { recursive: true });
  const written = new Set();
  for (const [index, diagram] of all.entries()) {
    const svg = finish(rendered[index], diagram);
    const leftover = new Set(
      (/<style>([\s\S]*?)<\/style>/u.exec(svg)?.[1] ?? "").match(
        /#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/giu,
      ),
    );
    if (leftover.size > 0)
      console.log(
        `  ${diagram.file}: Mermaid's own colours remain for rules this diagram does not use: ${[...leftover].join(", ")}`,
      );
    await writeFile(new URL(diagram.file, DIAGRAM_DIRECTORY), `${svg}\n`);
    written.add(diagram.file);
    console.log(`  ${diagram.file}  ${diagram.title}`);
  }
  for (const name of await readdir(DIAGRAM_DIRECTORY))
    if (name.endsWith(".svg") && !written.has(name)) {
      await rm(new URL(name, DIAGRAM_DIRECTORY));
      console.log(`  removed ${name}: no diagram renders to it any more`);
    }
} finally {
  await browser.close();
}
