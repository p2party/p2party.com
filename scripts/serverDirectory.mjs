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
//   node scripts/serverDirectory.mjs --local origin=http://127.0.0.1:port ...
//
// --write loads each origin's signed descriptor with the SDK's loadDirectory,
// which verifies its signature and its origin, and keeps what a door needs:
// the origin, the operator's key and name, and the signal, lookup and relay
// roles. (A room matches the name against the lookup the visitor agreed to
// before it uses the lookup server of an operator it reached.)
// Without origins it refreshes the origins already in the file. --check loads
// them again and fails if the file differs from what the operators sign now,
// if a signal instance does not speak the SDK's door protocol yet, or if a link on the hosted
// stores would find no signaling server of the stores' operator: such a link
// has no backup way in. Run it before every deploy.
//
// --local is for a stack on this machine (e2e/one-room-stack.sh): it reads
// each origin's descriptor from the local address given for it, verifies it
// for that origin as --write does, and prints the directory a stack's build
// names in VITE_SERVER_DIRECTORY. Loopback servers have no TLS, so a signal
// URL there is printed with ws: in place of the wss: its operator signed.
// ============================================================================
import { readFileSync, writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { configureRoom, linkDoorInstances } from "@p2party/rooms";
import {
  DOOR_PROTOCOL_VERSION as PROTOCOL,
  readServerDescriptor,
} from "@p2party/protocol";
import { loadDirectory } from "@p2party/net";
import pilot from "../vendor/rendezvous-pilot.json" with { type: "json" };

const FILE = new URL("../src/content/server-directory.json", import.meta.url);
const DESCRIPTOR = "/.well-known/p2party-server.json";

/** What a door needs of a verified descriptor. */
const doorEntry = ({ origin, operator, roles }) => {
  const kept = {};
  for (const role of ["signal", "lookup", "relay"])
    if (roles[role]) kept[role] = roles[role];
  return {
    origin,
    operator: { key: operator.key, name: operator.name },
    roles: kept,
  };
};

/** Signal instances that do not speak this release's protocol yet. */
const staleOf = (descriptors) =>
  descriptors
    .filter((d) => d.roles.signal && d.software.protocol !== PROTOCOL)
    .map((d) => `${d.origin} speaks ${String(d.software.protocol)}`);

/**
 * Whether a room link on the hosted stores has a backup way in: the SDK's
 * linkDoorInstances finds the stores' operator by the key of the entry at the
 * first store's origin, and that operator's signal instances by that key.
 */
function linkDoorProblem(instances) {
  configureRoom({ pilot });
  if (linkDoorInstances({}, instances).length) return;
  return (
    `no signaling server is listed under the operator key of ${pilot.stores[0]}, ` +
    "which runs the hosted introduction stores: a room link would have no backup way in"
  );
}

const fail = (problems, what = "src/content/server-directory.json") => {
  console.error(`${what}: ${problems.join("; ")}`);
  process.exit(1);
};

const [mode, ...args] = process.argv.slice(2);
if (mode === "--local") {
  const descriptors = await Promise.all(
    args.map(async (pair) => {
      const [origin, address] = pair.split("=");
      const response = await fetch(new URL(DESCRIPTOR, address), {
        signal: AbortSignal.timeout(15_000),
      });
      const descriptor = await readServerDescriptor(
        await response.json(),
        origin,
      );
      if (!descriptor) throw new Error(`No verified descriptor from ${origin}`);
      return descriptor;
    }),
  );
  const instances = descriptors.map(doorEntry).map((entry) => {
    const url = entry.roles.signal && new URL(entry.roles.signal.url);
    if (url?.hostname === "127.0.0.1") url.protocol = "ws:";
    return url
      ? { ...entry, roles: { ...entry.roles, signal: { url: url.href } } }
      : entry;
  });
  const problems = [...staleOf(descriptors), linkDoorProblem(instances)];
  if (problems.some(Boolean))
    fail(problems.filter(Boolean), "The local stack's directory");
  console.log(JSON.stringify({ protocol: PROTOCOL, instances }));
} else if (mode === "--write" || mode === "--check") {
  const saved = JSON.parse(readFileSync(FILE, "utf8"));
  // Read from the file alone, so it is reported even where no operator answers.
  const door =
    mode === "--check" ? linkDoorProblem(saved.instances) : undefined;
  const wanted = args.length
    ? args
    : saved.instances.map(({ origin }) => origin);
  const verified = await loadDirectory(wanted, AbortSignal.timeout(15_000));
  const missing = wanted.filter((o) => !verified.some((d) => d.origin === o));
  if (missing.length)
    fail(
      [door, `no verified descriptor from ${missing.join(", ")}`].filter(
        Boolean,
      ),
    );
  const instances = wanted.map((origin) =>
    doorEntry(verified.find((d) => d.origin === origin)),
  );
  const stale = staleOf(verified);
  if (mode === "--write") {
    writeFileSync(
      FILE,
      `${JSON.stringify({ protocol: PROTOCOL, instances }, null, 2)}\n`,
    );
    const warnings = [...stale, linkDoorProblem(instances)].filter(Boolean);
    if (warnings.length) console.warn(`Written, but ${warnings.join("; ")}`);
  } else {
    const problems = [...stale, door];
    if (!isDeepStrictEqual(saved.instances, instances))
      problems.push("the bundled entries differ from what the operators sign");
    if (problems.some(Boolean)) fail(problems.filter(Boolean));
  }
} else {
  console.error(
    "Usage: node scripts/serverDirectory.mjs --write [origin ...] | --check | --local origin=address ...",
  );
  process.exit(2);
}
