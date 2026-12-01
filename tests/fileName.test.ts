import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import {
  displayFileName,
  FALLBACK_FILE_NAME,
  MAX_FILE_NAME_LENGTH,
} from "../src/lib/roomAttachment";

const codes = (text: string) =>
  Array.from(text, (character) =>
    character.codePointAt(0)!.toString(16).padStart(4, "0"),
  ).join(" ");

describe("a peer's file name cannot lie", () => {
  test("a right-to-left override cannot turn an .exe into a .pdf", () => {
    // Displayed raw, this reads "invoiceexe.pdf".
    expect(displayFileName("invoice‮fdp.exe")).toBe("invoicefdp.exe");
  });

  test("every bidirectional and format control is removed", () => {
    for (const control of [
      "‎",
      "‏",
      "‪",
      "‫",
      "‬",
      "‭",
      "‮",
      "⁦",
      "⁧",
      "⁨",
      "⁩",
      "​", // zero width space
      "⁠", // word joiner
      "﻿", // zero width no-break space
      "­", // soft hyphen
      "\u0007", // bell
      "\u007F", // delete
      "\u009B", // a C1 control
    ])
      expect({
        control: codes(control),
        name: displayFileName(`re${control}port.pdf`),
      }).toEqual({
        control: codes(control),
        name: "report.pdf",
      });
  });

  test("a Persian name keeps its zero-width non-joiner", () => {
    const persian = "می‌خواهم.pdf"; // می‌خواهم.pdf
    expect(codes(displayFileName(persian))).toBe(codes(persian));
  });

  test("an Indic conjunct keeps its joiner", () => {
    const devanagari = "क्‍ष.txt"; // क्‍ष.txt
    expect(codes(displayFileName(devanagari))).toBe(codes(devanagari));
  });

  test("a family emoji stays one sequence", () => {
    const family = "\u{1F468}‍\u{1F469}‍\u{1F467}.png";
    expect(codes(displayFileName(family))).toBe(codes(family));
    const segments = [
      ...new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(
        displayFileName(family),
      ),
    ];
    expect(segments[0].segment).toBe("\u{1F468}‍\u{1F469}‍\u{1F467}");
  });

  test("a joiner between Latin letters, in the extension, or at an end goes", () => {
    expect(displayFileName("inv‍oice.pdf")).toBe("invoice.pdf");
    expect(displayFileName("file.p‍df")).toBe("file.pdf");
    expect(displayFileName("‌file.pdf‍")).toBe("file.pdf");
    // Greek and Cyrillic do not write with joiners either.
    expect(displayFileName("α‌β.txt")).toBe("αβ.txt");
    expect(displayFileName("а‍б.txt")).toBe("аб.txt");
  });

  test("whitespace collapses to single spaces", () => {
    expect(displayFileName("  my \n\t notes\r\n  final .txt ")).toBe(
      "my notes final .txt",
    );
  });

  test("a long name is shortened in the middle and keeps its extension", () => {
    const long = `${"a".repeat(300)}.pdf`;
    const shown = displayFileName(long);
    expect([...shown]).toHaveLength(MAX_FILE_NAME_LENGTH);
    expect(shown.endsWith("….pdf")).toBe(true);
  });

  test("nothing left becomes a fixed name", () => {
    for (const empty of ["", "‮", "  ​ ", ".", "‍"])
      expect(displayFileName(empty)).toBe(FALLBACK_FILE_NAME);
  });
});

describe("every place that shows or saves a peer's file name uses it", () => {
  test("no component reads a message's file name past the function", () => {
    const sources = (directory: string): string[] =>
      readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
          ? sources(join(directory, entry.name))
          : /\.tsx?$/u.test(entry.name)
            ? [join(directory, entry.name)]
            : [],
      );
    const root = join(import.meta.dir, "..", "src");
    // Over whitespace-collapsed source, so a check split across lines reads
    // as one: a file name is either the argument of displayFileName(), or
    // tested for presence with that call as the branch taken.
    const raw = [
      ...sources(join(root, "components")),
      ...sources(join(root, "pages")),
    ].flatMap((file) => {
      const text = readFileSync(file, "utf8")
        .replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//gu, "")
        .replace(/\s+/gu, " ");
      return [...text.matchAll(/\.filename\b/gu)]
        .filter(({ index }) => {
          const before = text.slice(Math.max(0, index - 60), index);
          const after = text.slice(index, index + 60);
          return !(
            /displayFileName\([\w.]*$/u.test(before) ||
            /^\.filename \? displayFileName\(/u.test(after)
          );
        })
        .map(
          ({ index }) =>
            `${file.slice(root.length + 1)}: …${text.slice(Math.max(0, index - 30), index + 30)}…`,
        );
    });
    expect(raw).toEqual([]);
    expect(
      readFileSync(join(root, "components", "RoomItem", "index.tsx"), "utf8"),
    ).toContain("fileName: displayFileName");
  });
});
