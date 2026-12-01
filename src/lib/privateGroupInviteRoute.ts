import { ROLLING_VERSION } from "./rollingGroupProtocol";
export const GROUP_HANDOFF_KEY = "p2party.groupReload.v1";

export const PRIVATE_GROUP_INVITE_PREFIX = "p2party-private-group-v1.";
export const BLIND_GROUP_INVITE_PREFIX = "p2party-group-blind-v1.";
export const LEGACY_ROLLING_GROUP_PREFIX = "p2party-private-group-v2.";
export const ROLLING_GROUP_INVITE_PREFIX = `p2party-private-group-v${ROLLING_VERSION}.`;
export function isPrivateGroupInviteFragment(hash: string): boolean {
  return (
    hash.startsWith("#" + PRIVATE_GROUP_INVITE_PREFIX) ||
    hash.startsWith("#" + BLIND_GROUP_INVITE_PREFIX) ||
    hash.startsWith("#" + LEGACY_ROLLING_GROUP_PREFIX) ||
    hash.startsWith("#" + ROLLING_GROUP_INVITE_PREFIX)
  );
}
