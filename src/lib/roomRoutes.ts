import { peerInviteFragment, privateGroupInviteFragment } from "p2party/room";
import { INVITE_ORIGIN } from "./siteServers";

/** The room page. Every way into a room arrives here. */
export const ROOM_PATH = "/r/";

/**
 * The link people share: a room's invitation, opening on the room page.
 * Members certify and sign the form without the page (groupEntryLink), so a
 * link means the same to every member whichever page they opened it on.
 */
export const roomLink = (link: string) =>
  link.replace(INVITE_ORIGIN + "/#", INVITE_ORIGIN + ROOM_PATH + "#");

/**
 * The SDK reads a pasted link only at the site's root, the form a room
 * signs. A link to the room page is the same link: read it as that form.
 */
const signedForm = (text: string) =>
  text.trim().replace(INVITE_ORIGIN + ROOM_PATH + "#", INVITE_ORIGIN + "/#");

/** The fragment of a pasted link, code or invitation this site opens. */
export const pastedInviteFragment = (text: string) =>
  peerInviteFragment(signedForm(text));

/** The fragment of a pasted room invitation, or nothing. */
export const roomInviteFragment = (text: string) =>
  privateGroupInviteFragment(signedForm(text));
