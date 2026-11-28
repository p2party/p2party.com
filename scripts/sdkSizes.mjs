#!/usr/bin/env node
// ============================================================================
// Measure the vendored SDK release: the archive, the script-tag bundle the CDN
// serves as p2party.min.js, and the cryptography module every browser fetches.
//
// The sizes come from the tarball package.json depends on, read straight out
// of the archive, so /developers/ cannot state a size for some other build.
//   node scripts/sdkSizes.mjs --write   write src/content/sdk-sizes.json
//   node scripts/sdkSizes.mjs --check   fail if that file is out of date
//
// Raw sizes must match exactly. Compressed sizes depend on the zlib build
// inside Node, so they are checked within a tolerance, and the page rounds
// them to the nearest 10 KiB.
// ============================================================================
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { gunzipSync, gzipSync } from "node:zlib";

const root = new URL("..", import.meta.url);
const OUTPUT = new URL("src/content/sdk-sizes.json", root);

/** The files measured, by their path inside the package. */
export const MEASURED = ["lib/index.min.js", "lib/libcrypto.wasm"];

/** The vendored archive package.json depends on. */
export const vendoredTarball = () => {
  const { dependencies } = JSON.parse(
    readFileSync(new URL("package.json", root), "utf8"),
  );
  const match = /^file:(vendor\/p2party-(.+)\.tgz)$/u.exec(
    dependencies.p2party,
  );
  if (!match) throw new Error("package.json does not depend on a vendored SDK");
  return { path: new URL(match[1], root), version: match[2] };
};

/** The regular files in a tar stream, by name. POSIX ustar headers only. */
const untar = (tar) => {
  const files = new Map();
  for (let at = 0; at + 512 <= tar.length;) {
    const header = tar.subarray(at, at + 512);
    if (header.every((byte) => byte === 0)) break;
    const field = (start, length) =>
      header
        .subarray(start, start + length)
        .toString("latin1")
        .replace(/\0.*$/su, "");
    const size = Number.parseInt(field(124, 12).trim() || "0", 8);
    const prefix = field(345, 155);
    const name = (prefix ? `${prefix}/` : "") + field(0, 100);
    const type = field(156, 1);
    if (type === "0" || type === "")
      files.set(name, tar.subarray(at + 512, at + 512 + size));
    at += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
};

/** Sizes in bytes: raw, and gzip at level 9 as a server would send them. */
export const measureSdk = () => {
  const { path, version } = vendoredTarball();
  const archive = readFileSync(path);
  const files = untar(gunzipSync(archive));
  return {
    version,
    archive: archive.length,
    files: MEASURED.map((name) => {
      const bytes = files.get(`package/${name}`);
      if (!bytes) throw new Error(`The SDK archive has no ${name}`);
      return {
        path: name,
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
  if (recorded.archive !== measured.archive)
    problems.push(
      `archive is ${measured.archive} bytes, not ${recorded.archive}`,
    );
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
