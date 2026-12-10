import {
  BLIND_GROUP_INVITE_PREFIX,
  isPrivateGroupInviteFragment,
  peerInviteFragment,
} from "@p2party/rooms";
import { INVITE_ORIGIN } from "./siteServers";
import { ROOM_PATH } from "../pages/routeTable";

const INVITE_FRAGMENT = "#invite=";
const PROTOCOL_FRAGMENT = "#" + BLIND_GROUP_INVITE_PREFIX;

/** URL presentation only: signed invitations keep the SDK's wire format. */
export const siteRoomFragment = (fragment: string) =>
  fragment.startsWith(PROTOCOL_FRAGMENT)
    ? INVITE_FRAGMENT + fragment.slice(PROTOCOL_FRAGMENT.length)
    : fragment;

export const protocolRoomFragment = (fragment: string) =>
  fragment.startsWith(INVITE_FRAGMENT)
    ? PROTOCOL_FRAGMENT + fragment.slice(INVITE_FRAGMENT.length)
    : fragment;

export const isRoomInviteFragment = (fragment: string) =>
  isPrivateGroupInviteFragment(protocolRoomFragment(fragment));

/** When a room has no reusable invitation, its fragment names it in this tab. */
export const localRoomId = (fragment: string) =>
  /^#room=([0-9a-f]{32})$/.exec(fragment)?.[1];

/**
 * The link people share: a room's invitation, opening on the room page.
 * Members certify and sign the form without the page (groupEntryLink), so a
 * link means the same to every member whichever page they opened it on.
 */
export const roomLink = (link: string) =>
  link
    .replace(INVITE_ORIGIN + "/#", INVITE_ORIGIN + ROOM_PATH + "#")
    .replace(PROTOCOL_FRAGMENT, INVITE_FRAGMENT);

/** The fragment of a pasted link, code or invitation this site opens. A
 * link opens on the room page or at the site's root, the form a room signs. */
export function pastedInviteFragment(text: string): string | undefined {
  const value = text.trim();
  if (URL.canParse(value)) {
    const url = new URL(value);
    url.hash = protocolRoomFragment(url.hash);
    return peerInviteFragment(url.href, ROOM_PATH);
  }
  return peerInviteFragment(protocolRoomFragment(value), ROOM_PATH);
}

/** The fragment of a pasted room invitation, or nothing. */
export function roomInviteFragment(text: string): string | undefined {
  const fragment = pastedInviteFragment(text);
  return fragment && isPrivateGroupInviteFragment(fragment)
    ? fragment
    : undefined;
}
