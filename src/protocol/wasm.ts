/**
 * The single source of truth for the self-hosted libcrypto.wasm.
 *
 * p2party ships an SRI pinned INSIDE its bundle, so this only redirects WHERE
 * the bytes come from — integrity is still enforced against the build pin.
 * The store-free `p2party/session` entry does not share the root module's
 * loader state: omitting `wasmBinary` there falls back to the versioned CDN,
 * which 404s for a version that has not been published yet. Both entries must
 * therefore be pointed at this same file.
 *
 * Keep the version in the path in step with package.json's vendored tarball —
 * scripts/verifyLocalDependency.mjs derives the expected public path from the
 * lockfile version and fails the build if they diverge.
 */
export const SELF_HOSTED_WASM_PATH = "/vendor/p2party-0.17.0/libcrypto.wasm";

/**
 * The SHA-384 the vendored SDK pins for that module, and the init it passes to
 * its fetch. tests/wasmPrefetch.test.ts reads both from the vendored package
 * and from the module's bytes, so a new SDK build fails it until these follow.
 */
export const SELF_HOSTED_WASM_INTEGRITY =
  "sha384-vDjnb66aoxATbFGr+3bH1k6zuofJfgPMrEBXnVIPO9iRUIVoIoeyGpT7ZrXtaHis";
export const SDK_WASM_REQUEST: RequestInit = {
  integrity: SELF_HOSTED_WASM_INTEGRITY,
};

let prefetched: Promise<void> | undefined;

/**
 * Fetch the module before the SDK needs it, as the same request the SDK will
 * make: the same address, integrity, mode and credentials. The response is
 * read through, so the HTTP cache holds all of it, and dropped; the SDK's own
 * fetch is then answered from the cache, still checks the hash itself, and is
 * the only place the bytes are compiled. Called when someone is about to make
 * or join a room: on the room pages, and when the landing page's button that
 * makes one is pointed at or focused.
 */
export const prefetchCryptoModule = (): void => {
  if (typeof window === "undefined" || prefetched !== undefined) return;
  prefetched = fetch(
    new URL(SELF_HOSTED_WASM_PATH, window.location.href),
    SDK_WASM_REQUEST,
  )
    .then((response) => response.arrayBuffer())
    .then(
      () => undefined,
      () => {
        // The SDK will fetch it, and report a failure, when it needs it.
        prefetched = undefined;
      },
    );
};

let cachedWasmBinary: Promise<ArrayBuffer> | undefined;

/** Fetch (once per page) the self-hosted WASM bytes for `p2party/session`. */
export const loadSessionWasmBinary = (): Promise<ArrayBuffer> => {
  cachedWasmBinary ??= fetch(
    new URL(SELF_HOSTED_WASM_PATH, window.location.href),
    SDK_WASM_REQUEST,
  )
    .then((response) => {
      if (!response.ok)
        throw new Error(
          `Could not load the local cryptography module (${String(response.status)})`,
        );
      return response.arrayBuffer();
    })
    .catch((error: unknown) => {
      cachedWasmBinary = undefined;
      throw error;
    });
  return cachedWasmBinary;
};
