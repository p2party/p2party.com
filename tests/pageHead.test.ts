import { describe, expect, test } from "bun:test";
import {
  link,
  metaName,
  metaProperty,
  setHead,
  title,
} from "../scripts/pageHead.mjs";

const shell = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta
      name="description"
      content="Shell text."
    />
    <meta name="description" content="A stray copy." />
    <meta property="og:title" content="Shell" />
    <link rel="canonical" href="https://example.test/" />
    <title>Shell</title>
  </head>
  <body><div id="root"></div></body>
</html>
`;

describe("setHead", () => {
  test("replaces a tag written across lines and drops its copies", () => {
    const html = setHead(shell, {
      set: [metaName("description", 'Own "quoted" & <text>')],
    });
    expect(html.match(/name="description"/gu)).toHaveLength(1);
    expect(html).toContain(
      '<meta name="description" content="Own &quot;quoted&quot; &amp; &lt;text>" />',
    );
    expect(html).not.toContain("A stray copy.");
    // The removed copy takes its line with it.
    expect(html).not.toMatch(/\n[ \t]*\n[ \t]*<meta property/u);
  });

  test("adds what is missing at the end of the head, indented", () => {
    const html = setHead(shell, {
      set: [metaProperty("og:url", "https://example.test/x/")],
      append: ['<script type="application/ld+json">{}</script>'],
    });
    expect(html).toContain(
      '    <meta property="og:url" content="https://example.test/x/" />\n' +
        '    <script type="application/ld+json">{}</script>\n' +
        "  </head>",
    );
  });

  test("removes every element with a key, and keeps the rest byte for byte", () => {
    const html = setHead(shell, {
      set: [title("Own & title")],
      remove: ["link rel=canonical"],
    });
    expect(html).not.toContain("canonical");
    expect(html).toContain("<title>Own &amp; title</title>");
    expect(html.replace("<title>Own &amp; title</title>", "")).toBe(
      shell
        .replace("<title>Shell</title>", "")
        .replace(
          '    <link rel="canonical" href="https://example.test/" />\n',
          "",
        ),
    );
  });

  test("refuses to manage one element twice", () => {
    expect(() =>
      setHead(shell, { set: [link("canonical", "a"), link("canonical", "b")] }),
    ).toThrow();
  });
});
