import { createHmac } from "node:crypto";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";

const roles = ["web", "directory", "gateway", "store", "lookup", "relay"];
const reasons = ["same bearer", "same booking", "same window"];
const digestPattern = /^[0-9a-f]{128}$/;
const observationFields = new Set([
  "member",
  "operator",
  "host",
  "role",
  "atMs",
  "kind",
  "bytes",
  "label",
]);

/** Re-key the operator's own stored digest so published labels die with the run. */
export function operatorLabel(runKey, operator, storedDigest) {
  if (
    !Buffer.isBuffer(runKey) ||
    runKey.length !== 32 ||
    !validName(operator) ||
    !Buffer.isBuffer(storedDigest) ||
    ![32, 64].includes(storedDigest.length)
  )
    throw Error("Invalid operator digest or lab key");
  return createHmac("sha512", runKey)
    .update("p2party-netlab-operator-view-v1\0")
    .update(operator)
    .update("\0")
    .update(storedDigest)
    .digest("hex");
}

function entry(map, key, create) {
  if (!map.has(key)) map.set(key, create());
  return map.get(key);
}

function validName(value) {
  return typeof value === "string" && /^[a-z][a-z0-9._-]{0,127}$/i.test(value);
}

function validDigest(value) {
  return typeof value === "string" && digestPattern.test(value);
}

/** Analyze only sanitized observations from one fully observed, isolated run. */
export function operatorView(run) {
  const { members, coverage, observations, bookingRelations } = run;
  if (
    !Array.isArray(members) ||
    !members.length ||
    !members.every(validName) ||
    new Set(members).size !== members.length
  )
    throw Error("Expected distinct lab member names");
  const memberSet = new Set(members);
  if (
    !Array.isArray(coverage) ||
    coverage.length !== members.length ||
    new Set(coverage.map((c) => c.member)).size !== members.length ||
    !coverage.every((c) => memberSet.has(c.member) && c.complete === true)
  )
    throw Error("Incomplete capture: cannot establish unseen members");
  if (!Array.isArray(observations) || !Array.isArray(bookingRelations))
    throw Error("Expected observations and booking relations");
  const visibility = new Map(
    members.map((name) => [name, { seen: new Set(), labels: new Set() }]),
  );
  const operators = new Map();
  const operatorData = (operator) =>
    entry(operators, operator, () => ({
      labels: new Map(),
      bookings: new Map(),
      windows: new Map(),
    }));

  for (const { operator, booking, labels } of bookingRelations) {
    if (!validName(operator) || !validDigest(booking) || !Array.isArray(labels))
      throw Error("Invalid booking relation");
    const { bookings } = operatorData(operator);
    for (const label of labels) {
      if (!validDigest(label)) throw Error("Expected a run-scoped label");
      if (bookings.has(label) && bookings.get(label) !== booking)
        throw Error("Conflicting booking relation within one operator");
      bookings.set(label, booking);
    }
  }
  for (const observation of observations) {
    if (!Object.keys(observation).every((key) => observationFields.has(key)))
      throw Error("Unexpected field in sanitized lab observation");
    const { member, operator, host, role, atMs, kind, bytes, label } =
      observation;
    if (
      !memberSet.has(member) ||
      !validName(operator) ||
      !validName(host) ||
      !roles.includes(role) ||
      !["tcp", "udp", "request", "activity"].includes(kind) ||
      !Number.isFinite(atMs) ||
      atMs < 0 ||
      !Number.isSafeInteger(bytes) ||
      bytes < 0 ||
      (kind === "activity" && bytes !== 0) ||
      (label !== undefined && (kind !== "request" || !validDigest(label)))
    )
      throw Error("Invalid lab observation");
    const person = visibility.get(member);
    person.seen.add(role);
    const data = operatorData(operator);
    if (label !== undefined) {
      person.labels.add(label);
      entry(data.labels, label, () => new Set()).add(member);
    }
    // Fixed five-second intervals begin when the common lab clock starts.
    // Include transport-only observers in the competing population. Claim a
    // timing coincidence only for actual application requests to the same host.
    const window = entry(data.windows, Math.floor(atMs / 5000), () => ({
      active: new Set(),
      hosts: new Map(),
    }));
    window.active.add(member);
    if (kind === "request")
      entry(window.hosts, host, () => new Set()).add(member);
  }

  const links = new Map();
  function linkGroup(group, how) {
    const names = [...group].sort();
    for (let i = 0; i < names.length; i++) {
      for (let j = i + 1; j < names.length; j++) {
        const key = JSON.stringify([names[i], names[j], how]);
        links.set(key, [names[i], names[j], how]);
      }
    }
  }
  for (const { labels, bookings, windows } of operators.values()) {
    const byBooking = new Map();
    for (const [label, holders] of labels) {
      linkGroup(holders, "same bearer");
      const booking = bookings.get(label);
      if (booking !== undefined) {
        const joined = entry(byBooking, booking, () => new Set());
        for (const name of holders) joined.add(name);
      }
    }
    for (const holders of byBooking.values())
      linkGroup(holders, "same booking");
    for (const { active, hosts } of windows.values()) {
      if (active.size >= 5) continue;
      for (const visitors of hosts.values()) linkGroup(visitors, "same window");
    }
  }
  return {
    members: Object.fromEntries(
      [...visibility].map(([name, { seen, labels }]) => [
        name,
        {
          seenBy: roles.filter((r) => seen.has(r)),
          labels: [...labels].sort(),
        },
      ]),
    ),
    linkedPairs: [...links.values()].sort(
      (a, b) =>
        a[0].localeCompare(b[0]) ||
        a[1].localeCompare(b[1]) ||
        reasons.indexOf(a[2]) - reasons.indexOf(b[2]),
    ),
    darkMembers: members.filter((name) => visibility.get(name).seen.size === 0),
  };
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const file = process.argv[2];
  if (!file) throw Error("Provide a sanitized lab input (.json or .json.gz)");
  const bytes = await readFile(file);
  const run = JSON.parse(
    (file.endsWith(".gz") ? gunzipSync(bytes) : bytes).toString("utf8"),
  );
  process.stdout.write(JSON.stringify(operatorView(run), null, 2) + "\n");
}
