import { sha256 } from "./sha256";

/**
 * The identity of a diagram: SHA-256 of its Mermaid source, without trailing
 * whitespace, as lowercase hex.
 *
 * scripts/renderDiagrams.mjs stores this hash in each SVG it writes, and the
 * blog finds a code block's SVG by it, so an edited diagram cannot silently
 * keep the picture of its previous version.
 */
export const diagramHash = (source: string): string =>
  Array.from(sha256(new TextEncoder().encode(source.trimEnd())), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

/** The diagram's `accTitle`, which is its caption and text alternative. */
export const diagramTitle = (source: string): string | undefined =>
  /^[ \t]*accTitle[ \t]*:[ \t]*(.+?)[ \t]*$/mu.exec(source)?.[1];
