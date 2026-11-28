import { afterAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import releases from "../src/content/releases.json";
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
const tarball = (
  JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
    dependencies: { p2party: string };
  }
).dependencies.p2party.slice("file:".length);
for (const path of [
  join("scripts", "sdkSizes.mjs"),
  "package.json",
  tarball,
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
const shifted = (field: "bytes" | "gzip", by: number) => ({
  ...sdkSizes,
  files: sdkSizes.files.map((file, index) =>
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
    expect(sdkSizes.version).toBe(releases.sdk.version);
  });

  test("it runs from a path with a space and passes on the recorded sizes", () => {
    expect(scratch).toContain(" ");
    expect(run(["--check"])).toEqual({ status: 0, stderr: "" });
  });

  test("a wrong raw size fails, from that path too", () => {
    const result = run(["--check"], shifted("bytes", 1));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("lib/index.min.js");
  });

  test("a wrong archive size fails", () => {
    expect(
      run(["--check"], { ...sdkSizes, archive: sdkSizes.archive - 1 }).status,
    ).toBe(1);
  });

  test("compressed sizes may differ by a few hundred bytes between zlib builds", () => {
    expect(run(["--check"], shifted("gzip", 300))).toEqual({
      status: 0,
      stderr: "",
    });
    expect(run(["--check"], shifted("gzip", -600))).toEqual({
      status: 0,
      stderr: "",
    });
    // The figures Node 24's zlib produced for this archive.
    expect(
      run(["--check"], {
        ...sdkSizes,
        files: sdkSizes.files.map((file) => ({
          ...file,
          gzip: file.path.endsWith(".wasm") ? 100_414 : 174_427,
        })),
      }),
    ).toEqual({ status: 0, stderr: "" });
    // A difference the rounding could show is a failure.
    expect(run(["--check"], shifted("gzip", 20_000)).status).toBe(1);
  });

  test.each([
    [[]],
    [["--bogus"]],
    [["--check", "--bogus"]],
    [["--write", "x"]],
  ])("arguments %j are refused and nothing is written", (args) => {
    run(["--check"]);
    const before = statSync(join(scratch, SIZES)).mtimeMs;
    const altered = shifted("bytes", 7);
    const result = run(args, altered);
    const written = readFileSync(join(scratch, SIZES), "utf8");
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("Usage");
    expect(written).toBe(`${JSON.stringify(altered, null, 2)}\n`);
    expect(statSync(join(scratch, SIZES)).mtimeMs).toBeGreaterThanOrEqual(
      before,
    );
  });

  test("--write rewrites the file from the archive", () => {
    const result = run(["--write"], shifted("bytes", 7));
    expect(result).toEqual({ status: 0, stderr: "" });
    const written = JSON.parse(
      readFileSync(join(scratch, SIZES), "utf8"),
    ) as typeof sdkSizes;
    expect(written.version).toBe(sdkSizes.version);
    expect(written.archive).toBe(sdkSizes.archive);
    // The altered raw size was replaced by the measured one.
    expect(written.files.map(({ bytes }) => bytes)).toEqual(
      sdkSizes.files.map(({ bytes }) => bytes),
    );
    expect(recorded.length).toBeGreaterThan(0);
  });
});
