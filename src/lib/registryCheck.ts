import { releases } from "./releases";

/**
 * What the hosted signaling service makes of an SDK version someone would get
 * from the npm registry, judged against src/content/releases.json.
 */
export type RegistryVerdict =
  | { kind: "current" }
  | { kind: "newer" }
  | { kind: "older-accepted"; signalingProtocol: number }
  | { kind: "refused"; signalingProtocol: number | null };

const VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-[0-9A-Za-z.-]+)?$/u;

/** The numeric core of a release version, or null when it is not one. */
const core = (version: string) => {
  const match = VERSION.exec(version);
  return match ? [match[1], match[2], match[3]].map(Number) : null;
};

/** -1, 0 or 1 by numeric core; a pre-release sorts before its release. */
export const compareVersions = (left: string, right: string) => {
  const a = core(left);
  const b = core(right);
  if (!a || !b) throw new Error(`Not a release version: ${left} or ${right}`);
  for (let index = 0; index < 3; index += 1)
    if (a[index] !== b[index]) return a[index] < b[index] ? -1 : 1;
  const preA = left.includes("-");
  const preB = right.includes("-");
  return preA === preB ? 0 : preA ? -1 : 1;
};

const coreOf = (version: string) => version.replace(/-.*$/u, "");

export const registryVerdict = (version: string): RegistryVerdict => {
  if (core(version) === null)
    throw new Error(`Not a release version: ${version}`);
  const current = releases.sdk.version;
  if (version === current) return { kind: "current" };
  if (compareVersions(version, current) > 0) return { kind: "newer" };
  const row = releases.compatibility.find(
    ({ sdk: [from, to] }) =>
      compareVersions(coreOf(version), from) >= 0 &&
      compareVersions(coreOf(version), to) <= 0,
  );
  if (row)
    return row.signalingProtocol === releases.signaling.protocol
      ? { kind: "older-accepted", signalingProtocol: row.signalingProtocol }
      : { kind: "refused", signalingProtocol: row.signalingProtocol };
  // Older than every release this site lists that speaks the hosted
  // service's protocol: it speaks an older one.
  const first = releases.compatibility
    .filter(
      ({ signalingProtocol }) =>
        signalingProtocol === releases.signaling.protocol,
    )
    .map(({ sdk: [from] }) => from)
    .sort(compareVersions)[0];
  return compareVersions(coreOf(version), first) < 0
    ? { kind: "refused", signalingProtocol: null }
    : {
        kind: "older-accepted",
        signalingProtocol: releases.signaling.protocol,
      };
};

/** The registry's latest p2party version, read from the visitor's browser. */
export const REGISTRY_LATEST = "https://registry.npmjs.org/p2party/latest";

export const readRegistryVersion = async (signal?: AbortSignal) => {
  const response = await fetch(REGISTRY_LATEST, {
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    signal,
  });
  if (!response.ok)
    throw new Error(`registry answered ${String(response.status)}`);
  const { version } = (await response.json()) as { version?: unknown };
  if (typeof version !== "string" || core(version) === null)
    throw new Error("registry answer has no version");
  return version;
};
