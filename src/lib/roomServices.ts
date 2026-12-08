/**
 * The services p2party.com lends the peer-hosted room, loaded on first use
 * through one dynamic import from roomEnvironment.ts so the entry stays light.
 */
import { loadSessionWasmBinary } from "../protocol/wasm";

// A saved group file has its own origin and cannot read the website's account.
declare const __OFFLINE_GROUP__: boolean | undefined;

export const loadWasmBinary = loadSessionWasmBinary;

export const contactSignatureProvider = () =>
  import("@p2party/ledger-client/crypto");

/** A fresh member identity follows the account's signing algorithm. */
export async function signingPreference() {
  const { defaultSigningAlgorithm, identityAlgorithm } =
    await import("../protocol/contactSigning");
  if (typeof __OFFLINE_GROUP__ === "undefined" || !__OFFLINE_GROUP__) {
    const { default: sdk } = await import("../protocol/sdk");
    const { publicKey } = await sdk.getIdentityBackupStatus();
    if (publicKey) return identityAlgorithm(publicKey);
  }
  return defaultSigningAlgorithm;
}

/** The discovery module and the WASM it was built against, both pinned in
 * vendor/blind-rendezvous/provenance.json, load together. */
async function fetchBlindRendezvous() {
  const [module, wasm] = await Promise.all([
    import("../../vendor/blind-rendezvous/trial.mjs"),
    import("../../vendor/blind-rendezvous/provenance.json")
      .then(({ wasmPath, wasmIntegrity }) =>
        fetch(wasmPath, { integrity: wasmIntegrity }),
      )
      .then((response) => {
        if (!response.ok)
          throw Error("Could not load introduction cryptography.");
        return response.arrayBuffer();
      }),
  ]);
  return { module, wasm };
}

let blindAssets: ReturnType<typeof fetchBlindRendezvous> | undefined;
export function loadBlindRendezvous() {
  blindAssets ??= fetchBlindRendezvous().catch((error: unknown) => {
    blindAssets = undefined;
    throw error;
  });
  return blindAssets;
}
