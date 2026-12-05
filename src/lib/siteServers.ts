/**
 * The servers a build of this site names, fixed when it is built.
 *
 * A production build names the public ones. A staging build or a local stack
 * names its own with build-time variables, read by Vite when it builds and
 * never from the page:
 *
 * - `VITE_INVITE_ORIGIN`: the origin every invitation link names (see
 *   resolveInviteOrigin.ts).
 * - `VITE_SERVER_DIRECTORY`: the signal-role instances of the signed
 *   directory a room's doors use, as JSON in the shape of
 *   src/content/server-directory.json.
 * - `VITE_INTRODUCTION_STORES`: the two introduction stores, comma
 *   separated, in place of the hosted ones.
 *
 * Bundles made without Vite (the standalone fixtures in e2e/) have no
 * import.meta.env and get the public servers.
 */
import type { DoorInstance } from "p2party/room";
import pilot from "../../vendor/rendezvous-pilot.json";
import { resolveInviteOrigin } from "./resolveInviteOrigin";

export { PUBLIC_ORIGIN } from "./resolveInviteOrigin";

type Variable =
  "VITE_INVITE_ORIGIN" | "VITE_SERVER_DIRECTORY" | "VITE_INTRODUCTION_STORES";
const env = (name: Variable) =>
  typeof import.meta.env === "undefined"
    ? undefined
    : (import.meta.env[name] as string | undefined);

/** The origin every invitation link is built from. */
export const INVITE_ORIGIN = resolveInviteOrigin(env("VITE_INVITE_ORIGIN"));

const httpsOrigin = (value: string) =>
  URL.canParse(value) &&
  new URL(value).protocol === "https:" &&
  new URL(value).origin === value;

const stores = (value: string | undefined): [string, string] => {
  if (!value) return [pilot.stores[0], pilot.stores[1]];
  const named = value.split(",").map((origin) => origin.trim());
  if (named.length !== 2 || !named.every(httpsOrigin))
    throw new Error("VITE_INTRODUCTION_STORES names two https origins");
  return [named[0], named[1]];
};

/** The hosted introduction service, with this build's stores. */
export const hostedPilot = {
  ...pilot,
  stores: stores(env("VITE_INTRODUCTION_STORES")),
};

/**
 * The signal-role instances of the signed directory. They ship with the site
 * (scripts/serverDirectory.mjs verifies the operators' signed descriptors
 * when it writes them), so no browser asks an operator for them: a member
 * that never entered through an operator never contacts it. Loaded when a
 * room first needs them, so pages without a room carry none of it.
 */
export async function serverInstances(): Promise<DoorInstance[]> {
  const configured = env("VITE_SERVER_DIRECTORY");
  const { readServerDirectory, bundled } = await import("./serverDirectory");
  return readServerDirectory(configured ? JSON.parse(configured) : bundled);
}
