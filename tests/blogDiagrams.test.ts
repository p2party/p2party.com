import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";

import {
  BLOG_DIRECTORY,
  DIAGRAM_DIRECTORY,
  MAX_DIAGRAM_WIDTH,
  diagrams,
  storedHash,
  storedWidth,
} from "../scripts/diagrams.mjs";
import { diagramHash, diagramTitle } from "../src/lib/diagramSource";

/**
 * Every Mermaid block in the blog is shown as an SVG rendered ahead of time
 * by scripts/renderDiagrams.mjs. These fail when a block has no SVG, or when
 * its SVG was rendered from different source: edit a diagram and the test
 * names the file to regenerate.
 */
const all = diagrams();
const svg = (file: string) =>
  readFileSync(new URL(file, DIAGRAM_DIRECTORY), "utf8");

describe("blog diagrams", () => {
  test("the blog has diagrams and no Mermaid hidden in raw HTML", () => {
    expect(all.length).toBeGreaterThanOrEqual(6);
    for (const file of readdirSync(BLOG_DIRECTORY).filter((name) =>
      name.endsWith(".md"),
    ))
      expect({
        file,
        rawMermaid: /class=["']mermaid/u.test(
          readFileSync(new URL(file, BLOG_DIRECTORY), "utf8"),
        ),
      }).toEqual({ file, rawMermaid: false });
  });

  test.each(all.map((diagram) => [diagram.file, diagram] as const))(
    "%s was rendered from its post's current source",
    (file, diagram) => {
      expect({
        file,
        exists: existsSync(new URL(file, DIAGRAM_DIRECTORY)),
      }).toEqual({
        file,
        exists: true,
      });
      expect({ file, hash: storedHash(svg(file)) }).toEqual({
        file,
        hash: diagram.hash,
      });
    },
  );

  test.each(all.map((diagram) => [diagram.file, diagram] as const))(
    "%s has a title for its caption and text alternative",
    (file, diagram) => {
      expect(diagram.title?.length ?? 0).toBeGreaterThan(10);
      const root = /^<svg\b[^>]*>/u.exec(svg(file))?.[0] ?? "";
      expect(root).toContain('role="img"');
      expect(svg(file)).toContain(`>${diagram.title}</title>`);
    },
  );

  test.each(all.map((diagram) => [diagram.file] as const))(
    "%s is inert markup the page can inline",
    (file) => {
      const markup = svg(file);
      expect(markup).not.toMatch(/<script\b/iu);
      expect(markup).not.toMatch(/\son[a-z]+\s*=/iu);
      expect(markup).not.toMatch(/javascript:/iu);
      expect(markup).not.toMatch(/<foreignObject\b/iu);
      // Only Mermaid's own CSS; everything it styles uses the site palette.
      expect(markup.match(/<style\b/giu) ?? []).toHaveLength(1);
    },
  );

  test.each(all.map((diagram) => [diagram.file] as const))(
    "%s fits the article column on a desktop screen",
    (file) => {
      // Wider diagrams scroll at 1440px, where a mouse user may never see
      // the scrollbar. renderDiagrams.mjs refuses to write one.
      const width = storedWidth(svg(file));
      expect(width).toBeGreaterThan(0);
      expect(width).toBeLessThanOrEqual(MAX_DIAGRAM_WIDTH);
    },
  );

  test("no SVG is left over from a diagram that no longer exists", () => {
    const expected = new Set(all.map((diagram) => diagram.file));
    const present = existsSync(DIAGRAM_DIRECTORY)
      ? readdirSync(DIAGRAM_DIRECTORY).filter((name) => name.endsWith(".svg"))
      : [];
    expect(present.filter((name) => !expected.has(name))).toEqual([]);
  });

  test("the browser finds an SVG by the hash the renderer stored", () => {
    for (const diagram of all) {
      expect(diagramHash(diagram.source)).toBe(diagram.hash);
      expect(diagramHash(`${diagram.source}\n`)).toBe(diagram.hash);
      expect(diagramTitle(diagram.source)).toBe(diagram.title);
    }
  });
});
