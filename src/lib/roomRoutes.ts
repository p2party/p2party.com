import {
  BLIND_GROUP_INVITE_PREFIX,
  isPrivateGroupInviteFragment,
  peerInviteFragment,
} from "@p2party/rooms";
import { INVITE_ORIGIN } from "./siteServers";
import { ROOM_PATH } from "../pages/routeTable";
import { compactInvitation, expandInvitation } from "./compactInvitation";

import { INVITE_FRAGMENT } from "./roomAddress";
export { isRoomInviteFragment, localRoomId } from "./roomAddress";
const PROTOCOL_FRAGMENT = "#" + BLIND_GROUP_INVITE_PREFIX;

/** URL presentation only: signed invitations keep the SDK's wire format. */
export const siteRoomFragment = (fragment: string) =>
  fragment.startsWith(PROTOCOL_FRAGMENT)
    ? INVITE_FRAGMENT +
      compactInvitation(fragment.slice(PROTOCOL_FRAGMENT.length))
    : fragment;

export function protocolRoomFragment(fragment: string) {
  if (!fragment.startsWith(INVITE_FRAGMENT)) return fragment;
  const payload = expandInvitation(fragment.slice(INVITE_FRAGMENT.length));
  return payload ? PROTOCOL_FRAGMENT + payload : "";
}

/**
 * The link people share: a room's invitation, opening on the room page.
 * Members certify and sign the form without the page (groupEntryLink), so a
 * link means the same to every member whichever page they opened it on.
 */
export const roomLink = (link: string) =>
  link.startsWith(INVITE_ORIGIN + "/#")
    ? INVITE_ORIGIN +
      ROOM_PATH +
      siteRoomFragment(link.slice(INVITE_ORIGIN.length + 1))
    : link;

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
