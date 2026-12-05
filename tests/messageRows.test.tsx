import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { renderToString } from "react-dom/server";

import { MessageRow } from "../src/components/room/MessageRow";

/** The declarations of one class rule in the app stylesheet. */
const ruleDeclarations = (selector: string): Record<string, string> => {
  const css = readFileSync(
    join(import.meta.dir, "..", "src", "index.css"),
    "utf8",
  ).replace(/\/\*[\s\S]*?\*\//gu, "");
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  const body = new RegExp(`${escaped}\\s*\\{([^}]*)\\}`, "u").exec(css)?.[1];
  if (body === undefined) return {};
  return Object.fromEntries(
    body
      .split(";")
      .map((declaration) => declaration.trim())
      .filter((declaration) => declaration.length > 0)
      .map((declaration) => {
        const colon = declaration.indexOf(":");
        return [
          declaration.slice(0, colon).trim(),
          declaration.slice(colon + 1).trim(),
        ];
      }),
  );
};

/** The class list of the outermost element a component rendered. */
const rootClasses = (html: string): string[] =>
  (/^<[a-z]+[^>]*\sclass="([^"]*)"/u.exec(html)?.[1] ?? "").split(/\s+/u);

describe("long message histories", () => {
  test("message rows skip rendering while off screen", () => {
    // Every row of a long history used to be laid out and painted on every
    // render, visible or not. A row that is off screen now keeps only a
    // placeholder box; `auto` makes that box the row's last rendered size, so
    // scrolling back past it does not jump.
    const declarations = ruleDeclarations(".message-row");
    expect(declarations["content-visibility"]).toBe("auto");
    expect(declarations["contain-intrinsic-size"]).toMatch(
      /^auto \d+(\.\d+)?(px|rem)$/u,
    );

    // Both shapes of row carry the class on the element the list lays out:
    // the room page's direct child of the history, which is also what its
    // scroll anchoring measures.
    for (const own of [true, false]) {
      const html = renderToString(
        <MessageRow own={own} peerId={"ef".repeat(32)}>
          <p>hello</p>
        </MessageRow>,
      );
      expect(rootClasses(html)).toContain("message-row");
    }
  });
});
