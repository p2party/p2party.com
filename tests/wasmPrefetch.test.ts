import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  SDK_WASM_REQUEST,
  SELF_HOSTED_WASM_INTEGRITY,
  SELF_HOSTED_WASM_PATH,
} from "../src/protocol/wasm";

/**
 * The room pages fetch the cryptography module ahead of the SDK, so the
 * SDK's own fetch is answered from the cache. That only works when both
 * requests are the same request: the same address, the same `integrity`, and
 * the same mode and credentials. What the SDK asks for is read from the
 * vendored package itself, so a new SDK build fails here until the prefetch
 * follows it.
 */
const sdkPackage = new URL("../node_modules/p2party/", import.meta.url);
const sdkVersion = (
  JSON.parse(readFileSync(new URL("package.json", sdkPackage), "utf8")) as {
    version: string;
  }
).version;
// The entry the site's bundler resolves for `import p2party from "p2party"`.
const sdkSource = readFileSync(new URL("lib/index.mjs", sdkPackage), "utf8");

/** The init object the SDK passes to its WASM fetch, as written in its build. */
const sdkWasmRequest = () => {
  const call = /\bfetch\(([\w$]+),([\w$]+)\)/u.exec(sdkSource);
  if (call === null) throw new Error("the SDK's WASM fetch was not found");
  const init = new RegExp(
    `\\b${call[2].replace("$", "\\$")}=(\\{[^{}]*\\})`,
    "u",
  ).exec(sdkSource);
  if (init === null)
    throw new Error("the SDK's WASM fetch options were not found");
  // A plain object literal of string values in the minified build.
  return JSON.parse(init[1].replace(/([{,])([\w$]+):/gu, '$1"$2":')) as Record<
    string,
    string
  >;
};

const sha384 = (path: string | URL) =>
  `sha384-${createHash("sha384").update(readFileSync(path)).digest("base64")}`;

describe("the cryptography module is fetched ahead exactly as the SDK fetches it", () => {
  test("the same init: the SDK's integrity and nothing else", () => {
    expect(SDK_WASM_REQUEST).toEqual(sdkWasmRequest());
    expect(SDK_WASM_REQUEST).toEqual({ integrity: SELF_HOSTED_WASM_INTEGRITY });
  });

  test("the integrity is the vendored module's and the published copy's hash", () => {
    expect(sha384(new URL("lib/libcrypto.wasm", sdkPackage))).toBe(
      SELF_HOSTED_WASM_INTEGRITY,
    );
    expect(
      sha384(
        fileURLToPath(
          new URL(`../public${SELF_HOSTED_WASM_PATH}`, import.meta.url),
        ),
      ),
    ).toBe(SELF_HOSTED_WASM_INTEGRITY);
  });

  test("the same address: the self-hosted copy for the vendored version", () => {
    expect(SELF_HOSTED_WASM_PATH).toBe(
      `/vendor/p2party-${sdkVersion}/libcrypto.wasm`,
    );
    // src/protocol/sdk.ts points the SDK at this path and nothing else.
    const configured = readFileSync(
      new URL("../src/protocol/sdk.ts", import.meta.url),
      "utf8",
    );
    expect(configured).toContain(
      "p2party.setWasmSourceUrl(\n    new URL(SELF_HOSTED_WASM_PATH, window.location.href),\n  );",
    );
  });
});
