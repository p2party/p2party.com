import { ROLLING_VERSION } from "./rollingGroupProtocol";
import { PUBLIC_ORIGIN } from "./resolveInviteOrigin";
import { VOLUNTEER_MAX_SDP } from "./volunteerLimits";
export const GROUP_HANDOFF_KEY = "p2party.groupReload.v1";

export const PRIVATE_GROUP_INVITE_PREFIX = "p2party-private-group-v1.";
export const BLIND_GROUP_INVITE_PREFIX = "p2party-group-blind-v1.";
export const LEGACY_ROLLING_GROUP_PREFIX = "p2party-private-group-v2.";
export const ROLLING_GROUP_INVITE_PREFIX = `p2party-private-group-v${ROLLING_VERSION}.`;
export const MAX_GROUP_CODE = 4 * Math.ceil((2 * VOLUNTEER_MAX_SDP + 1024) / 3);
export function isPrivateGroupInviteFragment(hash: string): boolean {
  return (
    hash.startsWith("#" + PRIVATE_GROUP_INVITE_PREFIX) ||
    hash.startsWith("#" + BLIND_GROUP_INVITE_PREFIX) ||
    hash.startsWith("#" + LEGACY_ROLLING_GROUP_PREFIX) ||
    hash.startsWith("#" + ROLLING_GROUP_INVITE_PREFIX)
  );
}

/** Route the invite locally. The individual decoders validate its contents. */
export function privateGroupInviteFragment(input: string): string | undefined {
  if (input.length > MAX_GROUP_CODE + 100) return;
  const value = input.trim();
  let hash: string;
  if (value.startsWith("#") || value.startsWith("p2party-")) {
    hash = value.startsWith("#") ? value : "#" + value;
  } else {
    if (!URL.canParse(value)) return;
    const url = new URL(value);
    if (
      url.origin !== PUBLIC_ORIGIN ||
      url.pathname !== "/" ||
      url.search ||
      url.username ||
      url.password
    )
      return;
    hash = url.hash;
  }
  return isPrivateGroupInviteFragment(hash) ? hash : undefined;
}
