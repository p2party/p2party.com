import type { DoorInstance } from "p2party/room";
import directory from "../content/server-directory.json";

/** The directory this release ships with (scripts/serverDirectory.mjs). */
export const bundled: unknown = directory;

const httpsOrigin = (value: unknown): value is string =>
  typeof value === "string" &&
  URL.canParse(value) &&
  new URL(value).protocol === "https:" &&
  new URL(value).origin === value;

/** A secure WebSocket, or a plain one on this machine for a local stack. */
const signalUrl = (url: unknown) => {
  if (typeof url !== "string" || !URL.canParse(url)) return false;
  const { protocol, hostname } = new URL(url);
  return (
    protocol === "wss:" ||
    (protocol === "ws:" && ["127.0.0.1", "[::1]"].includes(hostname))
  );
};

/**
 * Read a directory strictly: HTTPS origins, an operator key for each, and
 * signal URLs that `signalUrl` accepts. Throws on anything else, so a build
 * pointed at a malformed directory fails where it is first used.
 */
export function readServerDirectory(value: unknown): DoorInstance[] {
  const instances = (value as { instances?: unknown } | null)?.instances;
  if (
    !Array.isArray(instances) ||
    !instances.every(
      (entry: Partial<DoorInstance> | null) =>
        !!entry &&
        httpsOrigin(entry.origin) &&
        typeof entry.operator?.key === "string" &&
        (entry.roles?.signal === undefined ||
          signalUrl(entry.roles.signal.url)),
    )
  )
    throw new Error("The server directory is malformed");
  return instances as DoorInstance[];
}
