import {
  readGroupEntry,
  reusableGroupEntry,
  type GroupEntry,
  BLIND_GROUP_INVITE_PREFIX,
  isRetiredRoomLink,
  readRollingInvite,
  type DynamicGroupInvite,
} from "@p2party/rooms";
import { roomInviteFragment } from "./roomRoutes";

/** Native byte encodings used to read invitations and authenticate a room. */
export const supportsRoomEncoding = () =>
  typeof Uint8Array.fromBase64 === "function" &&
  typeof Uint8Array.prototype.toBase64 === "function" &&
  typeof Uint8Array.fromHex === "function" &&
  typeof Uint8Array.prototype.toHex === "function";

/** What a pasted or opened invitation to a room kept by its members is. */
export type RoomInvitation =
  /** A room link: an introduction brings the guest in. */
  | { kind: "link"; entry: GroupEntry }
  /** An invitation carried by hand, answered with a reply. */
  | { kind: "by-hand"; offer: DynamicGroupInvite }
  /** A room format this release no longer opens, words-and-PIN rooms too. */
  | { kind: "retired" };

/**
 * Read an invitation on this device. Nothing is contacted. Throws when the
 * text is not a whole invitation, or names a kind this client cannot open:
 * the saved client has no introduction servers, so it cannot follow a link.
 */
export function readRoomInvitation(
  value: string,
  offline: boolean,
): RoomInvitation {
  // Every earlier room's link or code, and the words-and-PIN rooms' (the
  // SDK keeps the one list).
  if (isRetiredRoomLink(value)) return { kind: "retired" };
  const input = roomInviteFragment(value);
  if (!input) throw Error("Paste the complete invitation.");
  if (input.startsWith("#" + BLIND_GROUP_INVITE_PREFIX)) {
    if (offline) throw Error("Room links open on p2party.com.");
    return { kind: "link", entry: readGroupEntry(input) };
  }
  return { kind: "by-hand", offer: readRollingInvite(input) };
}

/** Only a valid, reusable room invitation belongs in a shareable address. */
export function shareableRoomInvitation(fragment: string) {
  try {
    const invite = readRoomInvitation(fragment, false);
    return invite.kind === "link" && reusableGroupEntry(invite.entry);
  } catch {
    return false;
  }
}
