/** Same-origin copy of the WASM shipped by @p2party/crypto. The build checks
 * these bytes and their SHA-512 against the package provenance. */
export const SELF_HOSTED_WASM_PATH = "/vendor/p2party-0.1.4/libcrypto.wasm";

/**
 * The SHA-512 the vendored SDK pins for that module, and the init it passes to
 * its fetch. tests/wasmPrefetch.test.ts reads both from the vendored package
 * and from the module's bytes, so a new SDK build fails it until these follow.
 */
export const SELF_HOSTED_WASM_INTEGRITY =
  "sha512-eS7LTwd7DqHT7EKmkHMrMlYw13U2ul8kC+MsMHa71QzRIrspKBvE0XE1PnsMvx0zWMu8ESxT6hZYZv1IOBPSIQ==";
export const SDK_WASM_REQUEST: RequestInit = {
  integrity: SELF_HOSTED_WASM_INTEGRITY,
};

let cachedWasmBinary: Promise<ArrayBuffer> | undefined;

/** Fetch (once per page) the self-hosted WASM bytes for `@p2party/session`. */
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

/** Warm the same integrity-checked bytes used by session callers. On failure,
 * the loader clears its cached promise so the next user action can retry. */
export const prefetchCryptoModule = (): void => {
  if (typeof window !== "undefined")
    void loadSessionWasmBinary().catch(() => undefined);
};
