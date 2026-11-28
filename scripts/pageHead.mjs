// ============================================================================
// Set a page's identity tags in an HTML document's <head>.
//
// The prerenderer used to find these with single-line regular expressions.
// index.html writes several of them across lines, so the patterns missed, and
// the fallback appended a second tag: every page carried the shell's generic
// description first and its own second, and the first is the one search
// engines and link previews read.
//
// Here the document is parsed, the managed elements are located by what they
// are (tag name plus name/property/rel), and their exact source ranges are
// replaced. The rest of the document is left byte for byte as it was.
// ============================================================================
import { parse } from "parse5";

const escapeAttribute = (value) =>
  String(value)
    .replace(/&/gu, "&amp;")
    .replace(/"/gu, "&quot;")
    .replace(/</gu, "&lt;");
const escapeText = (value) =>
  String(value).replace(/&/gu, "&amp;").replace(/</gu, "&lt;");

/**
 * What an element is, for the purpose of keeping one of it per page: `title`,
 * `meta name=…`, `meta property=…` or `link rel=…`. Anything else is not
 * managed and has no key.
 */
const keyOf = (tag, attributes) => {
  const get = (name) => attributes.find((attr) => attr.name === name)?.value;
  if (tag === "title") return "title";
  if (tag === "meta" && get("name") !== undefined)
    return `meta name=${get("name")}`;
  if (tag === "meta" && get("property") !== undefined)
    return `meta property=${get("property")}`;
  if (tag === "link" && get("rel") !== undefined)
    return `link rel=${get("rel")}`;
  return undefined;
};

/** A `<meta name>` element. */
export const metaName = (name, content) => ({
  tag: "meta",
  attrs: [
    ["name", name],
    ["content", content],
  ],
});
/** A `<meta property>` element (Open Graph). */
export const metaProperty = (property, content) => ({
  tag: "meta",
  attrs: [
    ["property", property],
    ["content", content],
  ],
});
/** A `<link rel href>` element. */
export const link = (rel, href) => ({
  tag: "link",
  attrs: [
    ["rel", rel],
    ["href", href],
  ],
});
/** The `<title>` element. */
export const title = (text) => ({ tag: "title", text });

const serialize = (element) => {
  if (element.tag === "title")
    return `<title>${escapeText(element.text)}</title>`;
  const attrs = element.attrs
    .map(([name, value]) => `${name}="${escapeAttribute(value)}"`)
    .join(" ");
  return `<${element.tag} ${attrs} />`;
};
const elementKey = (element) =>
  keyOf(
    element.tag,
    (element.attrs ?? []).map(([name, value]) => ({ name, value })),
  );

const headOf = (document) => {
  const html = document.childNodes.find((node) => node.nodeName === "html");
  const head = html?.childNodes.find((node) => node.nodeName === "head");
  if (!head?.sourceCodeLocation?.endTag)
    throw new Error("The document has no explicit <head> element");
  return head;
};

/**
 * Return `html` with each element in `set` present exactly once in <head> and
 * every element named in `remove` absent.
 *
 * An element that already exists is replaced where it stands, and any copies
 * after it are removed; one that does not is added at the end of <head>.
 * `remove` takes the same keys `set` derives, for example
 * `"link rel=canonical"`. `append` is raw markup added before `</head>`.
 */
export const setHead = (html, { set = [], remove = [], append = [] } = {}) => {
  const head = headOf(parse(html, { sourceCodeLocationInfo: true }));
  const existing = new Map();
  for (const node of head.childNodes) {
    if (!node.tagName) continue;
    const key = keyOf(node.tagName, node.attrs);
    if (key === undefined) continue;
    existing.set(key, [...(existing.get(key) ?? []), node.sourceCodeLocation]);
  }

  // Each edit replaces [start, end) of the original source.
  const edits = [];
  const lineStart = (offset) => html.lastIndexOf("\n", offset - 1) + 1;
  const removal = (location) => {
    // Take the element's whole line when it has one to itself, so a removed
    // tag does not leave an indented blank line behind.
    const start = lineStart(location.startOffset);
    const before = html.slice(start, location.startOffset);
    const end = html.indexOf("\n", location.endOffset);
    const after = html.slice(
      location.endOffset,
      end === -1 ? html.length : end,
    );
    return /^\s*$/u.test(before) && /^\s*$/u.test(after) && end !== -1
      ? { start, end: end + 1, text: "" }
      : { start: location.startOffset, end: location.endOffset, text: "" };
  };

  const added = [];
  const keys = new Set();
  for (const element of set) {
    const key = elementKey(element);
    if (key === undefined || keys.has(key))
      throw new Error(`Cannot manage this head element twice: ${key}`);
    keys.add(key);
    const [first, ...copies] = existing.get(key) ?? [];
    if (first)
      edits.push({
        start: first.startOffset,
        end: first.endOffset,
        text: serialize(element),
      });
    else added.push(serialize(element));
    for (const copy of copies) edits.push(removal(copy));
  }
  for (const key of remove) {
    if (keys.has(key)) throw new Error(`Cannot both set and remove ${key}`);
    for (const location of existing.get(key) ?? [])
      edits.push(removal(location));
  }

  const additions = [...added, ...append];
  if (additions.length > 0) {
    // Indent like the head's other children when </head> has its own line.
    const close = head.sourceCodeLocation.endTag.startOffset;
    const at = lineStart(close);
    const ownLine = /^[ \t]*$/u.test(html.slice(at, close));
    const indent = ownLine ? html.slice(at, close) + "  " : "";
    const position = ownLine ? at : close;
    edits.push({
      start: position,
      end: position,
      text: additions.map((markup) => `${indent}${markup}\n`).join(""),
    });
  }

  edits.sort((left, right) => right.start - left.start);
  for (let index = 1; index < edits.length; index += 1)
    if (edits[index].end > edits[index - 1].start)
      throw new Error("Overlapping head edits");
  return edits.reduce(
    (document, edit) =>
      document.slice(0, edit.start) + edit.text + document.slice(edit.end),
    html,
  );
};
