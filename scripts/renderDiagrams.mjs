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

import { DIAGRAM_DIRECTORY, MAX_DIAGRAM_WIDTH, diagrams } from "./diagrams.mjs";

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
  // Without wrap, Mermaid sizes a note to the span between its participants
  // and lets longer text run out of it. Font sizes match the flowcharts'.
  sequence: {
    useMaxWidth: false,
    mirrorActors: false,
    wrap: true,
    noteFontSize: 15,
    messageFontSize: 15,
    actorFontSize: 15,
  },
  // Mermaid scopes this to the diagram's id, so it outranks its defaults: the
  // site's 2px borders, label backgrounds solid enough to read over a line,
  // and a paper-coloured halo where a message label crosses a lifeline.
  themeCSS: [
    ".node rect, .node polygon, .node path, .node circle, .actor, .note { stroke-width: 2px; }",
    ".edgeLabel rect { opacity: 1; }",
    ".messageText { paint-order: stroke fill; stroke: var(--diagram-paper); stroke-width: 5px; stroke-linejoin: round; }",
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

/**
 * Every piece of text that Mermaid draws inside a box, checked against that
 * box, and all text against the diagram's own frame. Runs in the page, on the
 * SVG as Mermaid laid it out. Returns one line per problem, and how many
 * labels were checked against a box, so a pass can be told from a check that
 * found nothing to check.
 *
 * A label is inside when all four corners of its text box are inside the
 * shape's geometry, so a diamond is checked as a diamond, not as its bounds.
 */
function spills(svgMarkup) {
  const host = document.createElement("div");
  host.innerHTML = svgMarkup;
  document.body.append(host);
  const root = host.querySelector("svg");
  const TOLERANCE = 1;
  const problems = [];
  let boxed = 0;
  const quote = (text) =>
    JSON.stringify(text.textContent.replace(/\s+/g, " ").trim().slice(0, 56));
  const corners = (box) => [
    [box.left + TOLERANCE, box.top + TOLERANCE],
    [box.right - TOLERANCE, box.top + TOLERANCE],
    [box.left + TOLERANCE, box.bottom - TOLERANCE],
    [box.right - TOLERANCE, box.bottom - TOLERANCE],
  ];
  const contains = (shape, box) => {
    const toShape = shape.getScreenCTM().inverse();
    return corners(box).every(([x, y]) => {
      const point = new DOMPoint(x, y).matrixTransform(toShape);
      return shape.isPointInFill(point) || shape.isPointInStroke(point);
    });
  };
  const describe = (shape) =>
    `${shape.tagName}${[...shape.classList].map((name) => `.${name}`).join("")}`;
  // The box Mermaid draws a label in, for every kind of label that has one.
  const boxOf = (text) => {
    const node = text.closest(".node");
    if (node)
      return (
        node.querySelector(":scope > .label-container") ??
        [...node.children].find((child) => child instanceof SVGGeometryElement)
      );
    const edgeLabel = text.closest(".edgeLabel");
    if (edgeLabel) return edgeLabel.querySelector("rect.background");
    const cluster = text.closest(".cluster");
    if (cluster) return cluster.querySelector(":scope > rect");
    const group = text.parentElement;
    if (text.classList.contains("noteText"))
      return group.querySelector(":scope > rect.note");
    if (text.classList.contains("actor"))
      return group.querySelector(":scope > rect.actor");
    if (text.classList.contains("labelText"))
      return group.querySelector(":scope > .labelBox");
    return undefined;
  };
  const frame = root.getBoundingClientRect();
  for (const text of root.querySelectorAll("text")) {
    if (!text.textContent.trim()) continue;
    const box = text.getBoundingClientRect();
    const shape = boxOf(text);
    if (shape) boxed += 1;
    if (shape === null)
      problems.push(`text ${quote(text)} has lost the box it belongs in`);
    else if (shape !== undefined && !contains(shape, box)) {
      const bounds = shape.getBoundingClientRect();
      problems.push(
        `text ${quote(text)} spills out of its ${describe(shape)}: ` +
          `the text is ${Math.round(box.width)}x${Math.round(box.height)}px, ` +
          `the box ${Math.round(bounds.width)}x${Math.round(bounds.height)}px`,
      );
    }
    if (
      box.left < frame.left - TOLERANCE ||
      box.right > frame.right + TOLERANCE ||
      box.top < frame.top - TOLERANCE ||
      box.bottom > frame.bottom + TOLERANCE
    )
      problems.push(`text ${quote(text)} is cut off by the diagram's edge`);
  }
  host.remove();
  return { problems, boxed };
}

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
    return `<svg ${kept} role="img" style="--diagram-width: ${Math.ceil(Number(width))}px" data-source-sha512="${escapeAttribute(hash)}">`;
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
  await page.addScriptTag({ content: spills.toString() });
  const rendered = await page.evaluate(
    async ({ configuration, jobs }) => {
      const { mermaid } = window;
      mermaid.initialize(configuration);
      const results = [];
      for (const { id, source } of jobs) {
        const { svg } = await mermaid.render(id, source);
        // spills() was added to the page by the script tag above.
        results.push({ svg, ...spills(svg) });
      }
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

  // Nothing is written until every diagram passes.
  const failures = all.flatMap((diagram, index) => {
    const width = Number(
      /^<svg\b[^>]*\swidth="([0-9.]+)"/u.exec(rendered[index].svg)?.[1],
    );
    return [
      ...rendered[index].problems,
      ...(width > MAX_DIAGRAM_WIDTH
        ? [
            `it is ${Math.ceil(width)}px wide and would scroll at 1440px, where the widest that fits is ${MAX_DIAGRAM_WIDTH}px: draw it top to bottom or shorten its labels`,
          ]
        : []),
    ].map((problem) => `  ${diagram.file}: ${problem}`);
  });
  if (failures.length > 0) {
    console.error(`No diagram was written:\n${failures.join("\n")}`);
    process.exitCode = 1;
  } else await write(rendered);
} finally {
  await browser.close();
}

async function write(rendered) {
  await mkdir(DIAGRAM_DIRECTORY, { recursive: true });
  const written = new Set();
  for (const [index, diagram] of all.entries()) {
    const svg = finish(rendered[index].svg, diagram);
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
    console.log(
      `  ${diagram.file}  ${diagram.title} (${rendered[index].boxed} labels inside their boxes)`,
    );
  }
  for (const name of await readdir(DIAGRAM_DIRECTORY))
    if (name.endsWith(".svg") && !written.has(name)) {
      await rm(new URL(name, DIAGRAM_DIRECTORY));
      console.log(`  removed ${name}: no diagram renders to it any more`);
    }
}
