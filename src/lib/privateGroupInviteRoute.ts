import { BLIND_CHAT_PATH, isBlindInvite } from "./blindChatRoute";
import { isVolunteerInviteFragment } from "./openVolunteerSettings";
import { ROLLING_VERSION } from "./rollingGroupProtocol";
import { PUBLIC_ORIGIN } from "./resolveInviteOrigin";
import { VOLUNTEER_MAX_SDP } from "./volunteerLimits";
/** The room page. Every way into a room arrives here. */
export const ROOM_PATH = "/r/";
export const LOOKUP_DIRECTORY_KEY = "p2party.lookup-directory.v1";
export const GROUP_HANDOFF_KEY = "p2party.groupReload.v3";

export const PRIVATE_GROUP_INVITE_PREFIX = "p2party-private-group-v1.";
export const BLIND_GROUP_INVITE_PREFIX = "p2party-group-blind-v4.";
// Every peer-hosted room before the current format retired with no
// compatibility reader (rollingGroupProtocol says what the format added).
export const retiredGroupPrefixes = [
  PRIVATE_GROUP_INVITE_PREFIX,
  "p2party-private-group-v2.",
  "p2party-private-group-v3.",
  "p2party-private-group-v4.",
  "p2party-private-group-v5.",
  "p2party-group-blind-v1.",
  "p2party-group-blind-v2.",
  "p2party-group-blind-v3.",
];
export const ROLLING_GROUP_INVITE_PREFIX = `p2party-private-group-v${ROLLING_VERSION}.`;
export const MAX_GROUP_CODE = 4 * Math.ceil((2 * VOLUNTEER_MAX_SDP + 1024) / 3);
// The largest supported group signature includes the public key and 16,224
// signature bytes. Its base64url representation and the outer code are nested.
export const MAX_EXTENDED_GROUP_CODE = MAX_GROUP_CODE + 32 * 1024;
export const MAX_BLIND_GROUP_CODE = 48 * 1024;
export function isPrivateGroupInviteFragment(hash: string): boolean {
  return (
    hash.startsWith("#" + BLIND_GROUP_INVITE_PREFIX) ||
    retiredGroupPrefixes.some((prefix) => hash.startsWith("#" + prefix)) ||
    hash.startsWith("#" + ROLLING_GROUP_INVITE_PREFIX)
  );
}

/**
 * The link people share: a room's invitation, opening on the room page.
 * Members certify and sign the form without the page (groupEntryLink), so a
 * link means the same to every member whichever page they opened it on.
 */
export const roomLink = (link: string) =>
  link.replace(PUBLIC_ORIGIN + "/#", PUBLIC_ORIGIN + ROOM_PATH + "#");

/** Route the invite locally. The individual decoders validate its contents. */
export function peerInviteFragment(input: string): string | undefined {
  if (input.length > MAX_EXTENDED_GROUP_CODE + 100) return;
  const value = input.trim();
  let hash: string;
  if (value.startsWith("#") || value.startsWith("p2party-")) {
    hash = value.startsWith("#") ? value : "#" + value;
  } else {
    if (!URL.canParse(value)) return;
    const url = new URL(value);
    if (
      url.origin !== PUBLIC_ORIGIN ||
      url.search ||
      url.username ||
      url.password
    )
      return;
    hash = url.hash;
    // A room link opens on the room page; links made before it existed name
    // the home page.
    const page = url.pathname.replace(/\/$/u, "") + "/";
    if (
      isBlindInvite(hash)
        ? url.pathname !== BLIND_CHAT_PATH
        : page !== "/" && page !== ROOM_PATH
    )
      return;
  }
  return isPrivateGroupInviteFragment(hash) ||
    isVolunteerInviteFragment(hash) ||
    isBlindInvite(hash)
    ? hash
    : undefined;
}

export function privateGroupInviteFragment(input: string) {
  const hash = peerInviteFragment(input);
  return hash && isPrivateGroupInviteFragment(hash) ? hash : undefined;
}
