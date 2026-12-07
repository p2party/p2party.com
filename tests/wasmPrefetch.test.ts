import { execFileSync } from "node:child_process";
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
const sdkPackage = new URL("../node_modules/@p2party/crypto/", import.meta.url);
const sdkVersion = (
  JSON.parse(readFileSync(new URL("package.json", sdkPackage), "utf8")) as {
    version: string;
  }
).version;
// A fresh process gives the crypto loader its first fetch and isolates its
// one-time URL choice from every other SDK user in this test process.
const sdkWasmRequest = () =>
  JSON.parse(
    execFileSync(
      process.execPath,
      [
        "-e",
        `
  const { setWasmSourceUrl, wasmLoader } = await import("@p2party/crypto");
  const source = new URL("https://example.invalid/libcrypto.wasm");
  setWasmSourceUrl(source);
  globalThis.fetch = async (url, init) => {
    if (url.href !== source.href) throw new Error("unexpected WASM location");
    console.log(JSON.stringify(init));
    throw new Error("request recorded");
  };
  await wasmLoader(new WebAssembly.Memory({initial: 32})).catch(error => {
    if (error.message !== "request recorded") throw error;
  });
`,
      ],
      { encoding: "utf8" },
    ),
  );
const sha512 = (path: string | URL) =>
  `sha512-${createHash("sha512").update(readFileSync(path)).digest("base64")}`;

describe("the cryptography module is fetched ahead exactly as the SDK fetches it", () => {
  test("the same init: the SDK's integrity and nothing else", () => {
    expect(SDK_WASM_REQUEST).toEqual(sdkWasmRequest());
    expect(SDK_WASM_REQUEST).toEqual({ integrity: SELF_HOSTED_WASM_INTEGRITY });
  });

  test("the integrity is the vendored module's and the published copy's hash", () => {
    expect(sha512(new URL("lib/libcrypto.wasm", sdkPackage))).toBe(
      SELF_HOSTED_WASM_INTEGRITY,
    );
    expect(
      sha512(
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
