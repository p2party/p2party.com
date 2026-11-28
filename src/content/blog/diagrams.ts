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

const bySource = new Map(
  Object.values(files).flatMap((svg) => {
    const hash = /^<svg\b[^>]*\sdata-source-sha256="([0-9a-f]{64})"/u.exec(
      svg,
    )?.[1];
    return hash ? [[hash, svg] as const] : [];
  }),
);

/** The SVG rendered from exactly this Mermaid source, if there is one. */
export const diagramSvg = (source: string): string | undefined =>
  bySource.get(diagramHash(source));
