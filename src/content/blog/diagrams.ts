import { diagramHash } from "../../lib/diagramSource";

/**
 * The blog's diagrams, rendered ahead of time by scripts/renderDiagrams.mjs.
 * Only SVG markup is bundled; Mermaid itself never reaches the browser.
 */
const files = import.meta.glob<string>("./diagrams/*.svg", {
  query: "?raw",
  import: "default",
  eager: true,
});

export interface RenderedDiagram {
  svg: string;
  /** The width Mermaid laid the diagram out at, in CSS pixels. */
  width: number;
}

const bySource = new Map(
  Object.values(files).flatMap((svg) => {
    const root = /^<svg\b[^>]*>/u.exec(svg)?.[0] ?? "";
    const hash = /\sdata-source-sha256="([0-9a-f]{64})"/u.exec(root)?.[1];
    const width = Number(/--diagram-width: ([0-9]+)px/u.exec(root)?.[1]);
    return hash && width > 0 ? [[hash, { svg, width }] as const] : [];
  }),
);

/** The SVG rendered from exactly this Mermaid source, if there is one. */
export const renderedDiagram = (source: string): RenderedDiagram | undefined =>
  bySource.get(diagramHash(source));
