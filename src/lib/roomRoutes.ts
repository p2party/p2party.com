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

/**
 * How a words-and-PIN room's link or saved address begins: its capability
 * (`/r#v5.…`), its address on one device (`/r/#local.…`) or its name
 * (`/rooms/#name-v3=…`). No other link begins this way.
 */
const RETIRED_ROOM = /^#(?:v\d+\.|local\.|name(?:-v\d+)?=)/u;

/** A words-and-PIN room's link, opened or pasted. This release opens none. */
export const retiredRoomLink = (text: string): boolean => {
  const value = text.trim();
  if (value.startsWith("#")) return RETIRED_ROOM.test(value);
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.origin === INVITE_ORIGIN && RETIRED_ROOM.test(url.hash);
};
