import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

/**
 * The room's toolbar is a row of icons on a phone. Each must say what it
 * does: an accessible name for a screen reader and a tooltip for a pointer.
 * The share control used to be named "qr".
 */
const root = join(import.meta.dir, "..");

interface Control {
  file: string;
  line: number;
  tag: string;
  attributes: Map<string, string>;
}

const jsxControls = (file: string): Control[] => {
  const source = ts.createSourceFile(
    file,
    readFileSync(join(root, file), "utf8"),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const found: Control[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) {
      const attributes = new Map<string, string>();
      for (const property of node.attributes.properties)
        if (ts.isJsxAttribute(property))
          attributes.set(
            property.name.getText(source),
            property.initializer?.getText(source) ?? "true",
          );
      found.push({
        file,
        line:
          source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
        tag: node.tagName.getText(source),
        attributes,
      });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
};

const sources = (directory: string): string[] =>
  readdirSync(join(root, directory), { withFileTypes: true }).flatMap(
    (entry) =>
      entry.isDirectory()
        ? sources(join(directory, entry.name))
        : /\.tsx$/u.test(entry.name)
          ? [join(directory, entry.name)]
          : [],
  );

/** A toolbar button: a NavbarItem, or anything rendered as one. */
const isToolbarControl = (control: Control) =>
  control.tag === "NavbarItem" ||
  control.attributes.get("as") === "{NavbarItem}";

describe("the room's icon-only controls say what they do", () => {
  const roomChrome = [
    ...sources("src/components/Nav"),
    "src/components/sidebar-layout.tsx",
  ];

  test("every toolbar control has an accessible name and a tooltip", () => {
    const unnamed = roomChrome
      .flatMap(jsxControls)
      .filter(isToolbarControl)
      .filter(
        (control) =>
          !control.attributes.has("aria-label") ||
          !control.attributes.has("title"),
      )
      .map(({ file, line, tag }) => `${file}:${String(line)} ${tag}`);
    expect(unnamed).toEqual([]);
  });

  test("no control is named after its icon", () => {
    const named = sources("src")
      .flatMap(jsxControls)
      .flatMap((control) => {
        const name = control.attributes.get("aria-label");
        return name !== undefined && /^['"{]*qr['"}]*$/iu.test(name)
          ? [`${control.file}:${String(control.line)}`]
          : [];
      });
    expect(named).toEqual([]);
  });

  test("the sender menu and the microphone are named too", () => {
    const sender = jsxControls(
      "src/components/MessageItem/MessageSenderDropdown.tsx",
    ).find((control) => control.tag === "DropdownButton");
    expect(sender?.attributes.has("aria-label")).toBe(true);
    expect(sender?.attributes.has("title")).toBe(true);
    const microphone = jsxControls(
      "src/components/MessageInput/MicrophoneButton.tsx",
    ).find((control) => control.tag === "Button");
    expect(microphone?.attributes.get("aria-label")).toBe(
      "'Record a voice message'",
    );
  });
});
