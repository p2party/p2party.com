#!/usr/bin/env node
// ============================================================================
// The directory entries a room's doors use, bundled with the site so that no
// browser asks an operator for them (R1: a member that never entered through
// an operator must never contact it). A room's words-and-PIN door ranks the
// signal-role entries; an invitation link's door is held at the signal
// entries of the operator that runs the link's introduction stores, found by
// that operator's key, so the stores' own entries are listed too.
//
//   node scripts/serverDirectory.mjs --write [origin ...]
//   node scripts/serverDirectory.mjs --check
//
// --write loads each origin's signed descriptor with the SDK's loadDirectory,
// which verifies its signature and its origin, and keeps what a door needs:
// the origin, the operator key and the signal, lookup and relay roles.
// Without origins it refreshes the origins already in the file. --check loads
// them again and fails if the file differs from what the operators sign now,
// or if a signal instance does not speak PROTOCOL yet.
// ============================================================================
import { readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { loadDirectory } from "p2party/session";

/** The signaling protocol the bundled SDK speaks at a door. */
const PROTOCOL = 8;
const FILE = new URL("../src/content/server-directory.json", import.meta.url);

const [mode, ...origins] = process.argv.slice(2);
if (mode !== "--write" && mode !== "--check") {
  console.error(
    "Usage: node scripts/serverDirectory.mjs --write [origin ...] | --check",
  );
  process.exit(2);
}
const saved = JSON.parse(readFileSync(FILE, "utf8"));
const wanted = origins.length
  ? origins
  : saved.instances.map(({ origin }) => origin);
const verified = await loadDirectory(wanted, AbortSignal.timeout(15_000));
const missing = wanted.filter((o) => !verified.some((d) => d.origin === o));
if (missing.length) {
  console.error(`No verified descriptor from ${missing.join(", ")}`);
  process.exit(1);
}
const instances = wanted.map((origin) => {
  const { operator, roles } = verified.find((d) => d.origin === origin);
  const kept = {};
  for (const role of ["signal", "lookup", "relay"])
    if (roles[role]) kept[role] = roles[role];
  return { origin, operator: { key: operator.key }, roles: kept };
});
const stale = verified
  .filter((d) => d.roles.signal && d.software.protocol !== PROTOCOL)
  .map((d) => `${d.origin} speaks ${String(d.software.protocol)}`);
if (mode === "--write") {
  writeFileSync(
    FILE,
    `${JSON.stringify({ protocol: PROTOCOL, instances }, null, 2)}\n`,
  );
  if (stale.length)
    console.warn(
      `Written, but not yet on protocol ${String(PROTOCOL)}: ${stale.join("; ")}`,
    );
} else {
  const problems = [...stale];
  if (!isDeepStrictEqual(saved.instances, instances))
    problems.push("the bundled entries differ from what the operators sign");
  if (problems.length) {
    console.error(`src/content/server-directory.json: ${problems.join("; ")}`);
    process.exit(1);
  }
}
