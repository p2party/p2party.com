import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

test("the slogan is exactly as the owner wrote it", () => {
  const home = readFileSync(
    new URL("../src/pages/home.tsx", import.meta.url),
    "utf8",
  );
  expect(home).toContain("Privacy that <span>fights back.</span>");
});

// Enable when the room entry points and their vocabulary are consolidated in plan 01 Task 11.
test.todo("retired room terms disappear from visitor-facing strings");
