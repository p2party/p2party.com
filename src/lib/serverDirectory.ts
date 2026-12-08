import { operatorOrigin, type DoorInstance } from "@p2party/rooms";
import directory from "../content/server-directory.json";

/** The directory this release ships with (scripts/serverDirectory.mjs). */
export const bundled: unknown = directory;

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
 * Read a directory strictly: HTTPS origins, an operator key and name for
 * each, and signal URLs that `signalUrl` accepts. Throws on anything else,
 * so a build pointed at a malformed directory fails where it is first used.
 */
export function readServerDirectory(value: unknown): DoorInstance[] {
  const instances = (value as { instances?: unknown } | null)?.instances;
  if (
    !Array.isArray(instances) ||
    !instances.every(
      (entry: Partial<DoorInstance> | null) =>
        !!entry &&
        operatorOrigin(entry.origin) &&
        typeof entry.operator?.key === "string" &&
        typeof entry.operator.name === "string" &&
        (entry.roles?.signal === undefined ||
          signalUrl(entry.roles.signal.url)),
    )
  )
    throw new Error("The server directory is malformed");
  return instances as DoorInstance[];
}

/** The same build-time directory is used for routing and consent. */
export function configuredServerDirectory(): DoorInstance[] {
  const configured = import.meta.env?.VITE_SERVER_DIRECTORY;
  return readServerDirectory(configured ? JSON.parse(configured) : bundled);
}

/** Show the host and port the browser will actually contact. */
export function signalingHosts(instances: readonly DoorInstance[]): string[] {
  return [
    ...new Set(
      instances.flatMap(({ roles }) =>
        roles.signal ? [new URL(roles.signal.url).host] : [],
      ),
    ),
  ];
}

/**
 * The signal-role instances of the signed directory. They ship with the site
 * (scripts/serverDirectory.mjs verifies the operators' signed descriptors
 * when it writes them), so no browser asks an operator for them: a member
 * that never entered through an operator never contacts it. The same local
 * directory supplies the hostnames shown before Join.
 */
export async function serverInstances(): Promise<DoorInstance[]> {
  return configuredServerDirectory();
}
