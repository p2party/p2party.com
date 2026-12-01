export const PRIVATE_GROUP_INVITE_PREFIX = "p2party-private-group-v1.";
export function isPrivateGroupInviteFragment(hash: string): boolean {
  return hash.startsWith("#" + PRIVATE_GROUP_INVITE_PREFIX);
}
