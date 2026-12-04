import p2party from "./sdk";
import {
  resolveRoomInvite,
  type ParsedRoomPolicyInvite,
  type RoomInviteResolution,
} from "./roomAccess";
import {
  prepareRoomUiTag,
  subscribeToRoomPurge,
  tryRoomUiTag,
} from "./roomUiKeys";
import {
  LOCAL_ROOM_ID,
  localRoomIdForTag,
  tagForLocalRoomId,
} from "./roomUiStorage";
import type { RoomPolicyV2 } from "./v4";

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
  policy: RoomPolicyV2;
  specified: Specified;
}

/** Rooms this page has opened, by local id. Gone with the page. */
const known = new Map<string, KnownRoom>();
subscribeToRoomPurge((room) => {
  if (room === undefined) known.clear();
  else
    for (const [id, entry] of known) {
      if (entry.roomUrl === room) known.delete(id);
    }
});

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
  policy: RoomPolicyV2,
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
export const savedRoomPath = (roomUrl: string, policy: RoomPolicyV2): string =>
  localRoomPath(rememberLocalRoom(roomUrl, policy, NOTHING_SPECIFIED));

/** Resolve once as the rooms list loads. Retired policies remain readable
 * list entries without a link. Generating a local address writes storage. */
export const savedRoomListEntry = async (room: UniqueRoom) => {
  try {
    await prepareRoomUiTag(room.roomUrl);
    if (!room.roomPolicy) return { ...room, inviteHref: undefined };
    const policy = p2party.decodeRoomPolicyV2(new Uint8Array(room.roomPolicy));
    return { ...room, inviteHref: savedRoomPath(room.roomUrl, policy) };
  } catch {
    return { ...room, inviteHref: undefined };
  }
};

// The SDK's own test for a server-assigned room id (p2party's UUID_ANY format
// check). It saves a room only when the room's id passes it.
const SERVER_ROOM_ID =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/iu;
const LONGEST_SAVE_WAIT_MS = 4000;

/**
 * Call `replace` once, when the room is saved on this device, and not before.
 * Returns a function that stops waiting.
 *
 * The signal is the SDK's saved rooms themselves: the room is among them, as
 * the read a reload or a bookmark of the local address makes (lookUpLocalRoom
 * below, matched by the same one-way tag), so once it is there the local
 * address will open it. Neither "the SDK holds the room" nor the room's id
 * is enough on its own. The SDK holds a room as soon as its join starts, with
 * the id "" while the server cannot be reached; it saves the room only once
 * the server has assigned an id (setRoom with a 64-character capability and a
 * UUID), and writes it after that id has reached the store. So the saved
 * rooms are read only once the id is the server's, and read again, waiting a
 * little longer each time, until the room is there.
 */
export const replaceInvitationOnceSaved = ({
  roomUrl,
  roomId,
  savedRooms,
  replace,
  retryMs = 250,
}: {
  roomUrl: string;
  /** The SDK's id for the room: "" until the server assigns one. */
  roomId: string;
  savedRooms: () => Promise<UniqueRoom[]>;
  replace: (savedRoomCount: number) => void;
  retryMs?: number;
}): (() => void) => {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
  };
  if (!SERVER_ROOM_ID.test(roomId)) return stop;
  let tag: string | undefined;
  try {
    tag = tryRoomUiTag(p2party.normalizeRoomCapability(roomUrl));
  } catch {
    tag = undefined;
  }
  if (tag === undefined) return stop;
  // Keep the invitation usable if IndexedDB never saves the room.
  const deadline = Date.now() + 60_000;
  const check = async (wait: number) => {
    let savedRoomCount: number | undefined;
    try {
      const rooms = await savedRooms();
      if (rooms.some((room) => tryRoomUiTag(room.roomUrl) === tag))
        savedRoomCount = rooms.length;
    } catch {
      // Not readable now: not known to be saved. Try again.
    }
    if (stopped) return;
    if (savedRoomCount !== undefined) {
      stopped = true;
      replace(savedRoomCount);
      return;
    }
    if (Date.now() + wait > deadline) return;
    timer = setTimeout(
      () => void check(Math.min(wait * 2, LONGEST_SAVE_WAIT_MS)),
      wait,
    );
  };
  void check(retryMs);
  return stop;
};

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
  const rooms = await savedRooms();
  const tags = await Promise.all(
    rooms.map((r) => prepareRoomUiTag(r.roomUrl).catch(() => undefined)),
  );
  const room = rooms[tags.indexOf(tag)];
  if (!room) return { kind: "invalid", problem: "not-saved" };
  // A purge may finish while the saved room tags are being calculated.
  try {
    if (tagForLocalRoomId(storage(), localId) !== tag)
      return { kind: "invalid", problem: "not-saved" };
  } catch {
    return { kind: "invalid", problem: "not-saved" };
  }
  let policy: RoomPolicyV2;
  try {
    if (!room.roomPolicy) return { kind: "invalid", problem: "outdated" };
    policy = p2party.decodeRoomPolicyV2(new Uint8Array(room.roomPolicy));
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
