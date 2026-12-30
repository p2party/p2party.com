#!/usr/bin/env node
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CHAIN, GENESIS } from "@p2party/wallet/format";
import { CANONICAL_GENESIS } from "@p2party/wallet/snapshot";
import pilot from "../vendor/rendezvous-pilot.json" with { type: "json" };
import { verifyRooms } from "./roomsIntegrity.mjs";

verifyRooms();
const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);
const genesisFile = readFileSync(
  path.join(projectRoot, "public/downloads/testnet-1/genesis.json"),
);
if (
  pilot.chainId !== CHAIN ||
  pilot.ledgerGenesis !== CANONICAL_GENESIS ||
  pilot.genesisFileSha256 !== GENESIS ||
  pilot.genesisFileSha512 !==
    "0x" + createHash("sha512").update(genesisFile).digest("hex")
)
  throw Error(
    "The hosted checkout, wallet or published testnet genesis differ.",
  );
const packageJson = JSON.parse(
  readFileSync(path.join(projectRoot, "package.json"), "utf8"),
);
const packageLock = JSON.parse(
  readFileSync(path.join(projectRoot, "package-lock.json"), "utf8"),
);
const lockEntry = packageLock.packages["node_modules/@p2party/crypto"];
if (packageJson.dependencies["@p2party/crypto"] !== lockEntry.version)
  throw new Error("The lockfile must pin the selected crypto version.");
const packagedWasm = readFileSync(
  new URL(import.meta.resolve("@p2party/crypto/libcrypto.wasm")),
);
const packagedProvenance = JSON.parse(
  readFileSync(
    new URL(import.meta.resolve("@p2party/crypto/libcrypto.provenance.json")),
    "utf8",
  ),
);
const publicWasmPath = path.join(
  projectRoot,
  "public",
  "vendor",
  `p2party-${lockEntry.version}`,
  "libcrypto.wasm",
);
const expectedRuntimeWasmPath = `/vendor/p2party-${lockEntry.version}/libcrypto.wasm`;
const runtimeWasmSource = readFileSync(
  path.join(projectRoot, "src", "protocol", "wasm.ts"),
  "utf8",
);
const configuredRuntimePaths = [
  ...runtimeWasmSource.matchAll(/SELF_HOSTED_WASM_PATH\s*=\s*"([^"]+)"/gu),
].map(([, configuredPath]) => configuredPath);
if (
  configuredRuntimePaths.length !== 1 ||
  configuredRuntimePaths[0] !== expectedRuntimeWasmPath
)
  throw new Error(
    `frontend runtime WASM path must be ${expectedRuntimeWasmPath}`,
  );
if (!existsSync(publicWasmPath))
  throw new Error(`Missing self-hosted p2party WASM: ${publicWasmPath}`);
const publicWasm = readFileSync(publicWasmPath);
const wasmSha512 = createHash("sha512").update(packagedWasm).digest("hex");
if (
  packagedProvenance.artifact?.bytes !== packagedWasm.byteLength ||
  packagedProvenance.artifact?.sha512 !== wasmSha512
)
  throw new Error("p2party tarball WASM does not match its provenance");
if (!publicWasm.equals(packagedWasm))
  throw new Error("self-hosted frontend WASM differs from the p2party tarball");
console.log(`p2party WASM SHA-512: ${wasmSha512}`);

// The blind-discovery experiment is a separate optional SDK browser entry.
const trial = path.join(projectRoot, "vendor/blind-rendezvous");
const discovery = JSON.parse(
  readFileSync(path.join(trial, "provenance.json"), "utf8"),
);
if (
  discovery.wasmPath !== expectedRuntimeWasmPath ||
  "sha512-" + createHash("sha512").update(publicWasm).digest("base64") !==
    discovery.wasmIntegrity ||
  !/^https:\/\/github\.com\/p2party\/p2party-js\/tree\/[0-9a-f]{40}\/examples\/browser-rendezvous$/.test(
    discovery.source,
  ) ||
  createHash("sha512")
    .update(readFileSync(path.join(trial, "trial.mjs")))
    .digest("hex") !== discovery.sha512 ||
  createHash("sha512")
    .update(readFileSync(path.join(trial, "localTrial.mjs")))
    .digest("hex") !== discovery.localTrialSha512 ||
  createHash("sha512")
    .update(readFileSync(path.join(trial, "profiles.json")))
    .digest("hex") !== discovery.profilesSha512
)
  throw new Error("Blind discovery module differs from its pinned SDK build.");
