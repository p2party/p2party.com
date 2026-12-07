#!/usr/bin/env node
// Measure the installed room module and the WASM it uses.
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";

const root = new URL("..", import.meta.url);
const OUTPUT = new URL("src/content/sdk-sizes.json", root);
export const MEASURED = ["rooms/lib/rooms.mjs", "crypto/lib/libcrypto.wasm"];

export const measureSdk = () => {
  const installed = new URL("node_modules/@p2party/", root);
  const { version } = JSON.parse(
    readFileSync(new URL("rooms/package.json", installed), "utf8"),
  );
  return {
    version,
    files: MEASURED.map((path) => {
      const bytes = readFileSync(new URL(path, installed));
      return {
        path,
        bytes: bytes.length,
        gzip: gzipSync(bytes, { level: 9 }).length,
      };
    }),
  };
};

/** Compressed sizes may differ by this fraction between zlib builds. */
export const GZIP_TOLERANCE = 0.02;

/** What differs between recorded and measured sizes, in words; empty if none. */
export const sizeDifferences = (recorded, measured) => {
  const problems = [];
  if (recorded.version !== measured.version)
    problems.push(`version ${recorded.version} is not ${measured.version}`);
  if ((recorded.files?.length ?? 0) !== measured.files.length)
    problems.push("the recorded files are not the measured ones");
  for (const file of measured.files) {
    const entry = recorded.files?.find(({ path }) => path === file.path);
    if (!entry) {
      problems.push(`${file.path} is not recorded`);
      continue;
    }
    if (entry.bytes !== file.bytes)
      problems.push(`${file.path} is ${file.bytes} bytes, not ${entry.bytes}`);
    if (Math.abs(entry.gzip - file.gzip) > file.gzip * GZIP_TOLERANCE)
      problems.push(
        `${file.path} compresses to ${file.gzip} bytes, not about ${entry.gzip}`,
      );
  }
  return problems;
};

// Run as a script, wherever the checkout is: compare file URLs, which escape
// spaces, of real paths, as import.meta.url names the module.
const invoked =
  process.argv[1] !== undefined &&
  pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url;

if (invoked) {
  const args = process.argv.slice(2);
  const mode = args.length === 1 ? args[0] : undefined;
  if (mode !== "--check" && mode !== "--write") {
    console.error("Usage: node scripts/sdkSizes.mjs --check | --write");
    process.exit(2);
  }
  const measured = measureSdk();
  if (mode === "--write")
    writeFileSync(OUTPUT, `${JSON.stringify(measured, null, 2)}\n`);
  else {
    const problems = sizeDifferences(
      JSON.parse(readFileSync(OUTPUT, "utf8")),
      measured,
    );
    if (problems.length > 0) {
      console.error(
        `src/content/sdk-sizes.json is out of date: ${problems.join("; ")}`,
      );
      process.exit(1);
    }
  }
}
