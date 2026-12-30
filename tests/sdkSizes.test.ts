import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { GZIP_TOLERANCE, MEASURED } from "../scripts/sdkSizes.mjs";
import sdkSizes from "../src/content/sdk-sizes.json";

const root = join(import.meta.dir, "..");
const SIZES = join("src", "content", "sdk-sizes.json");

/**
 * The script and everything it reads, copied into a directory whose path has
 * a space in it: the script must find itself and its inputs from there. The
 * repository itself is never moved.
 */
const scratch = mkdtempSync(join(tmpdir(), "p2party sizes "));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));
const installed = join("node_modules", "@p2party");
for (const path of [
  join("scripts", "sdkSizes.mjs"),
  join(installed, "rooms/package.json"),
  ...MEASURED.map((file) => join(installed, file)),
  SIZES,
]) {
  mkdirSync(join(scratch, path, ".."), { recursive: true });
  copyFileSync(join(root, path), join(scratch, path));
}
const recorded = readFileSync(join(scratch, SIZES), "utf8");

/** Run the copied script under node, as the build does, with `sizes` recorded. */
const run = (args: string[], sizes: typeof sdkSizes = sdkSizes) => {
  writeFileSync(join(scratch, SIZES), `${JSON.stringify(sizes, null, 2)}\n`);
  const result = spawnSync(
    "node",
    [join(scratch, "scripts", "sdkSizes.mjs"), ...args],
    {
      encoding: "utf8",
    },
  );
  return { status: result.status, stderr: result.stderr };
};

/** The recorded sizes with one file's figure changed by `by`. */
const shifted = (field: "bytes" | "gzip", by: number, sizes = sdkSizes) => ({
  ...sizes,
  files: sizes.files.map((file, index) =>
    index === 0 ? { ...file, [field]: file[field] + by } : file,
  ),
});

describe("scripts/sdkSizes.mjs measures the vendored archive", () => {
  test("this repository's sdk-sizes.json matches the archive", () => {
    const check = spawnSync("node", ["scripts/sdkSizes.mjs", "--check"], {
      cwd: root,
      encoding: "utf8",
    });
    expect({ status: check.status, stderr: check.stderr }).toEqual({
      status: 0,
      stderr: "",
    });
    expect(sdkSizes.version).toBe(
      JSON.parse(
        readFileSync(join(root, installed, "rooms/package.json"), "utf8"),
      ).version,
    );
  });

  test("it runs from a path with a space and passes on the recorded sizes", () => {
    expect(scratch).toContain(" ");
    expect(run(["--check"])).toEqual({ status: 0, stderr: "" });
  });

  test("a wrong raw size fails, from that path too", () => {
    const result = run(["--check"], shifted("bytes", 1));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("rooms/lib/rooms.mjs");
  });

  test("compressed sizes may differ by up to 2% between zlib builds", () => {
    // Measure with the same Node zlib that checks the boundary. The committed
    // measurement can already differ by a few bytes on this machine.
    expect(run(["--write"]).status).toBe(0);
    const local = JSON.parse(
      readFileSync(join(scratch, SIZES), "utf8"),
    ) as typeof sdkSizes;
    const within = Math.floor(local.files[0].gzip * GZIP_TOLERANCE);
    expect(GZIP_TOLERANCE).toBe(0.02);
    for (const sign of [-1, 1]) {
      expect(run(["--check"], shifted("gzip", sign * within, local))).toEqual({
        status: 0,
        stderr: "",
      });
      expect(
        run(["--check"], shifted("gzip", sign * (within + 1), local)).status,
      ).toBe(1);
    }
  });

  test.each([
    [[]],
    [["--bogus"]],
    [["--check", "--bogus"]],
    [["--write", "x"]],
  ])("arguments %j are refused and nothing is written", (args) => {
    const altered = shifted("bytes", 7);
    const result = run(args, altered);
    const written = readFileSync(join(scratch, SIZES), "utf8");
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("Usage");
    expect(written).toBe(`${JSON.stringify(altered, null, 2)}\n`);
  });

  test("--write rewrites the file from the archive", () => {
    const result = run(["--write"], shifted("bytes", 7));
    expect(result).toEqual({ status: 0, stderr: "" });
    const written = JSON.parse(
      readFileSync(join(scratch, SIZES), "utf8"),
    ) as typeof sdkSizes;
    expect(written.version).toBe(sdkSizes.version);
    // The altered raw size was replaced by the measured one.
    expect(written.files.map(({ bytes }) => bytes)).toEqual(
      sdkSizes.files.map(({ bytes }) => bytes),
    );
    expect(recorded.length).toBeGreaterThan(0);
  });
});
