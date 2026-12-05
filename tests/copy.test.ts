import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";

test("the slogan is exactly as the owner wrote it", () => {
  const home = readFileSync(
    new URL("../src/pages/home.tsx", import.meta.url),
    "utf8",
  );
  expect(home).toContain("Privacy that <span>fights back.</span>");
});

// Enable when the room entry points and their vocabulary are consolidated in plan 01 Task 11.
test.todo("retired room terms disappear from visitor-facing strings");

test("the guides use no em dash", () => {
  // The field notes are checked in blogContent.test.ts.
  const directory = new URL("../src/content/", import.meta.url);
  const guides = readdirSync(directory).filter((file) => file.endsWith(".md"));
  expect(guides).toContain("protocol.md");
  expect(guides).toContain("roadmap.md");
  for (const file of guides)
    expect({
      file,
      emDash: readFileSync(new URL(file, directory), "utf8").includes("—"),
    }).toEqual({ file, emDash: false });
});
