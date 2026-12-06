#!/usr/bin/env node
// ============================================================================
// Vendor an SDK release: one command for every place the site pins it.
//
//   node scripts/vendorSdk.mjs /path/to/p2party-<version>.tgz
//
// The tarball must have its SHA-512 beside it, as `<tarball>.sha512` in the
// `shasum -a 512` format, or passed as `--sha512 <hex>`. The script refuses a
// tarball whose digest differs, then:
//
// - copies it to vendor/p2party-<version>.tgz and removes the previous one;
// - points package.json and package-lock.json at it, with its integrity. A
//   release whose own dependencies changed is installed with `npm install`,
//   so the lockfile gains or drops what they bring;
// - copies its libcrypto.wasm to public/vendor/p2party-<version>/ and pins
//   that path and digest in src/protocol/wasm.ts;
// - pins the browser bundle's SHA-512 in src/content/releases.json and
//   records the new sizes. (The /developers/ example imports p2party/room
//   through a bundler, so it pins nothing.)
//
// Every JSON file it writes, and src/protocol/wasm.ts, is laid out by
// prettier, as `npm run format` would. Run `npm ci` afterwards, then
// `npm run provenance:check` and the tests.
// ============================================================================
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { format, resolveConfig } from "prettier";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const at = (...parts) => path.join(root, ...parts);
/** Text as the repository's formatter lays it out, so format:check passes. */
const writeFormatted = async (file, text) =>
  writeFileSync(
    file,
    await format(text, { ...(await resolveConfig(file)), filepath: file }),
  );
const writeJson = (file, value) =>
  writeFormatted(file, JSON.stringify(value, null, 2));

const args = process.argv.slice(2);
const tarball = args.find((arg) => arg.endsWith(".tgz"));
const digestFlag = args.indexOf("--sha512");
if (!tarball) {
  console.error(
    "Usage: node scripts/vendorSdk.mjs <p2party-version.tgz> [--sha512 <hex>]",
  );
  process.exit(2);
}

const bytes = readFileSync(tarball);
const sha512 = createHash("sha512").update(bytes).digest("hex");
const expected =
  digestFlag >= 0
    ? args[digestFlag + 1]
    : existsSync(`${tarball}.sha512`)
      ? readFileSync(`${tarball}.sha512`, "utf8").trim().split(/\s+/u)[0]
      : undefined;
if (!expected)
  throw new Error(
    `No SHA-512 for ${tarball}: put it in ${tarball}.sha512 or pass --sha512`,
  );
if (expected.toLowerCase() !== sha512)
  throw new Error(`${tarball} has SHA-512 ${sha512}, not ${expected}`);

/** The regular files of a ustar stream, by name. */
const untar = (tar) => {
  const files = new Map();
  for (let offset = 0; offset + 512 <= tar.length;) {
    const header = tar.subarray(offset, offset + 512);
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
      files.set(name, tar.subarray(offset + 512, offset + 512 + size));
    offset += 512 + Math.ceil(size / 512) * 512;
  }
  return files;
};
const files = untar(gunzipSync(bytes));
const entry = (name) => {
  const file = files.get(`package/${name}`);
  if (!file) throw new Error(`The tarball has no ${name}`);
  return file;
};
const manifest = JSON.parse(entry("package.json").toString("utf8"));
const version = manifest.version;
if (
  manifest.name !== "p2party" ||
  !/^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/u.test(version)
)
  throw new Error("The tarball is not a p2party release");
const wasm = entry("lib/libcrypto.wasm");
const bundle = entry("lib/index.min.js");
const sri = (data) =>
  `sha512-${createHash("sha512").update(data).digest("base64")}`;

// package.json and its lockfile.
const packageJson = JSON.parse(readFileSync(at("package.json"), "utf8"));
const previous = /^file:vendor\/p2party-(.+)\.tgz$/u.exec(
  packageJson.dependencies.p2party,
)?.[1];
const dependency = `file:vendor/p2party-${version}.tgz`;
copyFileSync(tarball, at("vendor", `p2party-${version}.tgz`));
if (previous && previous !== version)
  rmSync(at("vendor", `p2party-${previous}.tgz`), { force: true });
packageJson.dependencies.p2party = dependency;
await writeJson(at("package.json"), packageJson);

const lock = JSON.parse(readFileSync(at("package-lock.json"), "utf8"));
lock.packages[""].dependencies.p2party = dependency;
const locked = lock.packages["node_modules/p2party"];
const lockedDependencies = JSON.stringify(locked.dependencies ?? {});
if (lockedDependencies === JSON.stringify(manifest.dependencies ?? {})) {
  Object.assign(locked, {
    version,
    resolved: dependency,
    integrity: sri(bytes),
  });
  await writeJson(at("package-lock.json"), lock);
} else {
  console.log(`p2party ${version} changes its dependencies: npm install`);
  execFileSync("npm", ["install", dependency], {
    cwd: root,
    stdio: "inherit",
  });
}

// The self-hosted cryptography module and its pins.
if (previous && previous !== version)
  rmSync(at("public", "vendor", `p2party-${previous}`), {
    recursive: true,
    force: true,
  });
mkdirSync(at("public", "vendor", `p2party-${version}`), { recursive: true });
writeFileSync(
  at("public", "vendor", `p2party-${version}`, "libcrypto.wasm"),
  wasm,
);
const wasmSource = at("src", "protocol", "wasm.ts");
await writeFormatted(
  wasmSource,
  readFileSync(wasmSource, "utf8")
    .replace(
      /export const SELF_HOSTED_WASM_PATH =\s*"[^"]+";/u,
      `export const SELF_HOSTED_WASM_PATH =\n  "/vendor/p2party-${version}/libcrypto.wasm";`,
    )
    .replace(
      /export const SELF_HOSTED_WASM_INTEGRITY =\s*"[^"]+";/u,
      `export const SELF_HOSTED_WASM_INTEGRITY =\n  "${sri(wasm)}";`,
    ),
);

// The browser bundle's version and digest wherever the site names them.
const releasesPath = at("src", "content", "releases.json");
const releases = JSON.parse(readFileSync(releasesPath, "utf8"));
const before = releases.sdk.version;
Object.assign(releases.sdk, {
  version,
  release: `https://github.com/p2party/p2party-js/releases/tag/v${version}`,
  tarball: `https://github.com/p2party/p2party-js/releases/download/v${version}/p2party-${version}.tgz`,
  cdn: `https://cdn.p2party.com/@${version}/p2party.min.js`,
  integrity: sri(bundle),
});
const [current] = releases.compatibility;
if (current.sdk[0] === before && current.sdk[1] === before)
  current.sdk = [version, version];
else current.sdk[1] = version;
await writeJson(releasesPath, releases);

const { measureSdk } = await import("./sdkSizes.mjs");
await writeJson(at("src", "content", "sdk-sizes.json"), measureSdk());

console.log(
  [
    `Vendored p2party ${version} (was ${previous ?? "none"}).`,
    `  tarball SHA-512 ${sha512}`,
    `  libcrypto.wasm ${sri(wasm)}`,
    `  index.min.js   ${releases.sdk.integrity}`,
    "Next: npm ci && npm run provenance:check && npm test",
  ].join("\n"),
);
