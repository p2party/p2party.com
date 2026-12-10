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
import { operatorOrigin, stunHost } from "@p2party/rooms";
import pilot from "../../vendor/rendezvous-pilot.json";
import { resolveInviteOrigin } from "./resolveInviteOrigin";

import type {
  PrivateOptions,
  IntroductionLookup,
  LookupHint,
} from "@p2party/rooms";

export { PUBLIC_ORIGIN } from "./resolveInviteOrigin";

/** The origin every invitation link is built from. */
export const INVITE_ORIGIN = resolveInviteOrigin(
  import.meta.env?.VITE_INVITE_ORIGIN,
);

const stores = (value: string | undefined): [string, string] => {
  if (!value) return [pilot.stores[0], pilot.stores[1]];
  const named = value.split(",").map((origin) => origin.trim());
  if (named.length !== 2 || !named.every(operatorOrigin))
    throw new Error("VITE_INTRODUCTION_STORES names two https origins");
  return [named[0], named[1]];
};

/** The hosted introduction service, with this build's stores. */
export const hostedPilot = {
  ...pilot,
  stores: stores(import.meta.env?.VITE_INTRODUCTION_STORES),
};

export const lookupName = (lookup: LookupHint | IntroductionLookup) =>
  (lookup.url && stunHost(lookup.url)) || lookup.name;

/** The introduction servers a link or a reconnection goes through. */
export function introductionNames(service: PrivateOptions["service"]) {
  return service?.kind === "operators"
    ? service.operators.map(
        ({ name, origin, store }) =>
          `${name} (${origin}${store !== origin ? ", " + store : ""})`,
      )
    : (service?.kind === "custom" ? service.origins : hostedPilot.stores).map(
        (origin) => new URL(origin).host,
      );
}
