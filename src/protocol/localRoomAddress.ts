import p2party from "./sdk";
import {
  resolveRoomInvite,
  type ParsedRoomPolicyInvite,
  type RoomInviteResolution,
} from "./roomAccess";
import { tryRoomUiTag } from "./roomUiKeys";
import {
  LOCAL_ROOM_ID,
  localRoomIdForTag,
  tagForLocalRoomId,
} from "./roomUiStorage";
import { immediateRoomPolicy, type RoomPolicyV1 } from "./v4";

import type { UniqueRoom } from "p2party";

/**
 * A room's address on this device: `/r/#local.<id>`.
 *
 * An invitation link carries the room's capability after `#`, and once the
 * room is open that address stayed in the address bar for the whole visit,
 * and so in history, session restore, synced tabs, bookmarks and screenshots.
 * Once a room is accepted the address becomes a local one instead: a random
 * id that names the room only in this browser profile. The capability itself
 * is held in this page's memory and in the SDK's room store, and the
 * invitation link is only obtainable from Copy, Share and the QR code.
 *
 * A local address opens the room from memory while this page lives, and from
 * the SDK's saved rooms after a reload or from a bookmark, matched by the
 * room's one-way tag. Anywhere else it names nothing.
 */

const LOCAL_PREFIX = "#local.";

type Specified = ParsedRoomPolicyInvite["specified"];

const NOTHING_SPECIFIED: Specified = {
  wireVersion: false,
  authMode: false,
  pqMode: false,
  coverMode: false,
};

/** A room made here states its whole policy. */
export const EVERYTHING_SPECIFIED: Specified = {
  wireVersion: true,
  authMode: true,
  pqMode: true,
  coverMode: true,
};

interface KnownRoom {
  roomUrl: string;
  policy: RoomPolicyV1;
  specified: Specified;
}

/** Rooms this page has opened, by local id. Gone with the page. */
const known = new Map<string, KnownRoom>();

const newLocalId = (): string => {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/gu, "-")
    .replace(/\//gu, "_")
    .replace(/=+$/u, "");
};

/** Where a room lives on this device. */
export const localRoomPath = (localId: string): string =>
  `/r/${LOCAL_PREFIX}${localId}`;

/**
 * Give an open room its local address and return the id. The id is the one
 * this browser already gave the room, if any, so bookmarks keep working.
 * When storage refuses the write the id still works until the page closes.
 */
export const rememberLocalRoom = (
  roomUrl: string,
  policy: RoomPolicyV1,
  specified: Specified,
  storage: () => Storage = () => localStorage,
): string => {
  const canonical = p2party.normalizeRoomCapability(roomUrl);
  const tag = tryRoomUiTag(canonical);
  let id: string | undefined;
  try {
    if (tag !== undefined) id = localRoomIdForTag(storage(), tag, newLocalId);
  } catch {
    // Storage refused: the address will not survive a reload.
  }
  id ??=
    [...known].find(([, room]) => room.roomUrl === canonical)?.[0] ??
    newLocalId();
  known.set(id, { roomUrl: canonical, policy: { ...policy }, specified });
  return id;
};

/**
 * The address of a room saved in this browser, for the rooms list. Its saved
 * policy is the room's policy, so nothing about it is "stated" by a link.
 */
export const savedRoomPath = (roomUrl: string, policy: RoomPolicyV1): string =>
  localRoomPath(rememberLocalRoom(roomUrl, policy, NOTHING_SPECIFIED));

export type RoomAddressResolution =
  | RoomInviteResolution
  /** A local address this page has not opened: ask the saved rooms. */
  | { kind: "lookup"; localId: string };

/**
 * What a room address names, without waiting: an invitation, a local address
 * this page already knows, or a local address to look up.
 */
export const resolveRoomAddress = (
  pathname: string,
  hash: string,
  search: string,
): RoomAddressResolution => {
  if (
    !hash.startsWith(LOCAL_PREFIX) ||
    (pathname !== "/r" && pathname !== "/r/")
  )
    return resolveRoomInvite(pathname, hash, search);
  const localId = hash.slice(LOCAL_PREFIX.length);
  if (!LOCAL_ROOM_ID.test(localId))
    return { kind: "invalid", problem: "malformed" };
  const room = known.get(localId);
  if (!room) return { kind: "lookup", localId };
  return {
    kind: "valid",
    roomUrl: room.roomUrl,
    policy: { ...room.policy },
    specifiedPolicy: room.specified,
    address: "local",
  };
};

/**
 * Find a local address among the rooms the SDK saved in this browser. An id
 * this browser never gave out says the address belongs to another device; an
 * id whose room is no longer saved (purged, or never reached the server) says
 * that instead.
 */
export const lookUpLocalRoom = async (
  localId: string,
  storage: () => Storage,
  savedRooms: () => Promise<UniqueRoom[]>,
): Promise<RoomInviteResolution> => {
  let tag: string | undefined;
  try {
    tag = tagForLocalRoomId(storage(), localId);
  } catch {
    tag = undefined;
  }
  if (tag === undefined) return { kind: "invalid", problem: "unknown-local" };
  const room = (await savedRooms()).find(
    (candidate) => tryRoomUiTag(candidate.roomUrl) === tag,
  );
  if (!room) return { kind: "invalid", problem: "not-saved" };
  let policy: RoomPolicyV1;
  try {
    policy = room.roomPolicy
      ? p2party.decodeRoomPolicyV1(new Uint8Array(room.roomPolicy))
      : immediateRoomPolicy("nopin");
  } catch {
    // Saved by the retired protocol v3 build.
    return { kind: "invalid", problem: "outdated" };
  }
  const roomUrl = p2party.normalizeRoomCapability(room.roomUrl);
  known.set(localId, { roomUrl, policy, specified: NOTHING_SPECIFIED });
  return {
    kind: "valid",
    roomUrl,
    policy: { ...policy },
    specifiedPolicy: NOTHING_SPECIFIED,
    address: "local",
  };
};
