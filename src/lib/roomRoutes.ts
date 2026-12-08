import { peerInviteFragment, privateGroupInviteFragment } from "@p2party/rooms";
import { INVITE_ORIGIN } from "./siteServers";

/** The room page. Every way into a room arrives here. */
export const ROOM_PATH = "/r/";

/** When a room has no reusable invitation, its fragment names it in this tab. */
export const localRoomId = (fragment: string) =>
  /^#room=([0-9a-f]{32})$/.exec(fragment)?.[1];

/**
 * The link people share: a room's invitation, opening on the room page.
 * Members certify and sign the form without the page (groupEntryLink), so a
 * link means the same to every member whichever page they opened it on.
 */
export const roomLink = (link: string) =>
  link.replace(INVITE_ORIGIN + "/#", INVITE_ORIGIN + ROOM_PATH + "#");

/** The fragment of a pasted link, code or invitation this site opens. A
 * link opens on the room page or at the site's root, the form a room signs. */
export const pastedInviteFragment = (text: string) =>
  peerInviteFragment(text, ROOM_PATH);

/** The fragment of a pasted room invitation, or nothing. */
export const roomInviteFragment = (text: string) =>
  privateGroupInviteFragment(text, ROOM_PATH);
