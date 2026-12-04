import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

import { ROUTES } from "../scripts/siteRoutes.mjs";

/**
 * Every internal link names the address the host serves directly: a route
 * with its trailing slash. The prerendered pages are checked over the built
 * site (prerenderedSite.test.ts); the room's dialogs, menus and notices render
 * only in a browser, after hydration, so they are checked here over the
 * source: every literal link target in src/, whichever page it belongs to.
 *
 * The invitation link is not a literal (roomInvitePath builds it) and stays
 * /r#v3.…: the Android and iOS apps claim exactly the path /r.
 */
const root = join(import.meta.dir, "..");
const ROUTE_SET = new Set<string>(ROUTES);

const sources = (directory: string): string[] =>
  readdirSync(join(root, directory), { withFileTypes: true }).flatMap(
    (entry) =>
      entry.isDirectory()
        ? sources(join(directory, entry.name))
        : /\.tsx?$/u.test(entry.name)
          ? [join(directory, entry.name)]
          : [],
  );

/** Literal targets of href=, to= and navigate() in one file. */
const linkTargets = (file: string): { line: number; target: string }[] => {
  const source = ts.createSourceFile(
    file,
    readFileSync(join(root, file), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const found: { line: number; target: string }[] = [];
  const literal = (node: ts.Node | undefined): string | undefined => {
    if (!node) return undefined;
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node))
      return node.text;
    if (ts.isJsxExpression(node)) return literal(node.expression);
    return undefined;
  };
  const record = (node: ts.Node, target: string | undefined) => {
    if (target !== undefined && target.startsWith("/"))
      found.push({
        line:
          source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
        target,
      });
  };
  const visit = (node: ts.Node) => {
    if (
      ts.isJsxAttribute(node) &&
      ["href", "to"].includes(node.name.getText(source))
    )
      record(node, literal(node.initializer));
    if (
      ts.isCallExpression(node) &&
      node.expression.getText(source) === "navigate"
    )
      record(node, literal(node.arguments[0]));
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
};

describe("internal links name the addresses the host serves directly", () => {
  test("every literal link to a page in src/ ends its path with a slash", () => {
    const bare = sources("src").flatMap((file) =>
      linkTargets(file).flatMap(({ line, target }) => {
        const path = new URL(target, "https://p2party.com").pathname;
        const route = path.length > 1 ? path.replace(/\/+$/u, "") : path;
        return ROUTE_SET.has(route) && path !== "/" && !path.endsWith("/")
          ? [`${file}:${String(line)} ${target}`]
          : [];
      }),
    );
    expect(bare).toEqual([]);
  });

  test("the room's dialogs and notices are among the files checked", () => {
    const checked = new Map(
      [
        "src/components/alerts/ServerNotice.tsx",
        "src/components/room/ServerUnreachable.tsx",
        "src/components/room/InvitationProblem.tsx",
        "src/components/SharedWalletBalance.tsx",
      ].map((file) => [file, linkTargets(file).map(({ target }) => target)]),
    );
    expect(
      checked.get("src/components/alerts/ServerNotice.tsx")?.sort(),
    ).toEqual(["/privacy-policy/", "/terms-of-service/"]);
    for (const targets of checked.values())
      expect(targets.length).toBeGreaterThan(0);
  });
});
