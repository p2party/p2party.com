import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { UniqueRoom } from "p2party";

interface MemoryStorage extends Storage {
  rows: Map<string, string>;
}

const memoryStorage = (): MemoryStorage => {
  const rows = new Map<string, string>();
  return {
    rows,
    get length() {
      return rows.size;
    },
    clear: () => rows.clear(),
    getItem: (key) => rows.get(key) ?? null,
    key: (index) => [...rows.keys()][index] ?? null,
    removeItem: (key) => {
      rows.delete(key);
    },
    setItem: (key, value) => {
      rows.set(key, value);
    },
  };
};

// The SDK reads localStorage as it loads. Configurable, and only when nothing
// has stubbed it already: bun runs every test file in one process.
if (!("localStorage" in globalThis))
  Object.defineProperty(globalThis, "localStorage", {
    value: memoryStorage(),
    configurable: true,
    writable: true,
  });

const { default: p2party } = await import("p2party");
const {
  EVERYTHING_SPECIFIED,
  localRoomPath,
  lookUpLocalRoom,
  rememberLocalRoom,
  replaceInvitationOnceSaved,
  resolveRoomAddress,
  savedRoomListEntry,
} = await import("../src/protocol/localRoomAddress");
const { forgetRoomUiState, prepareRoomUiTag, tryRoomUiTag } =
  await import("../src/protocol/roomUiKeys");
const {
  forgetAllRoomUiState,
  guardReceiptAfterPurge,
  LOCAL_ROOM_ID,
  ROOM_ADDRESSES,
} = await import("../src/protocol/roomUiStorage");
const { inviteProblemWords } = await import("../src/lib/inviteProblems");
const { immediateRoomPolicy } = await import("../src/protocol/v4");

const newRoom = async () => {
  const capability = crypto.getRandomValues(new Uint8Array(32));
  const compact = p2party.encodeRoomCapabilityBase64Url(capability);
  const roomUrl = p2party.normalizeRoomCapability(compact);
  await prepareRoomUiTag(roomUrl);
  return { roomUrl, compact };
};
const policy = immediateRoomPolicy("nopin");

/** Everything the storage holds, keys and values, as one string. */
const everything = (storage: MemoryStorage) =>
  [...storage.rows].map(([key, value]) => `${key}=${value}`).join("\n");

const saved = (roomUrl: string): UniqueRoom => ({
  roomUrl,
  roomId: "00000000-0000-4000-8000-000000000000",
  roomPolicy: p2party.encodeRoomPolicyV2(policy).slice().buffer as ArrayBuffer,
  messageCount: 0,
  lastMessageMerkleRoot: "",
  createdAt: 0,
  updatedAt: 0,
});

describe("a room's local address", () => {
  test("is random, stable for one room, and names nothing elsewhere", async () => {
    const here = memoryStorage();
    const a = await newRoom();
    const b = await newRoom();
    const idA = rememberLocalRoom(
      a.roomUrl,
      policy,
      EVERYTHING_SPECIFIED,
      () => here,
    );
    const idB = rememberLocalRoom(
      b.roomUrl,
      policy,
      EVERYTHING_SPECIFIED,
      () => here,
    );
    expect(idA).toMatch(LOCAL_ROOM_ID);
    expect(idA).not.toBe(idB);
    expect(
      rememberLocalRoom(a.compact, policy, EVERYTHING_SPECIFIED, () => here),
    ).toBe(idA);
    // Another browser gives the same room an unrelated id.
    const there = memoryStorage();
    expect(
      rememberLocalRoom(a.roomUrl, policy, EVERYTHING_SPECIFIED, () => there),
    ).not.toBe(idA);
    expect(localRoomPath(idA)).toBe(`/r/#local.${idA}`);
  });

  test("storage holds no spelling of the capability", async () => {
    const here = memoryStorage();
    const room = await newRoom();
    rememberLocalRoom(room.roomUrl, policy, EVERYTHING_SPECIFIED, () => here);
    const stored = everything(here);
    expect(stored).toContain(ROOM_ADDRESSES);
    for (const spelling of [
      room.roomUrl,
      room.roomUrl.toUpperCase(),
      room.compact,
    ])
      expect(stored).not.toContain(spelling);
  });

  test("opens from this page's memory at once", async () => {
    const room = await newRoom();
    const id = rememberLocalRoom(
      room.roomUrl,
      policy,
      EVERYTHING_SPECIFIED,
      () => memoryStorage(),
    );
    const resolved = resolveRoomAddress("/r/", `#local.${id}`, "");
    expect(resolved).toMatchObject({
      kind: "valid",
      roomUrl: room.roomUrl,
      address: "local",
    });
  });

  test("a saved room without the current message policy cannot reconnect", async () => {
    const here = memoryStorage();
    const room = await newRoom();
    const id = rememberLocalRoom(
      room.roomUrl,
      policy,
      EVERYTHING_SPECIFIED,
      () => here,
    );
    const old = p2party.encodeRoomPolicyV2(policy).slice();
    old[4] = 1;
    old[24] = 0;
    for (const roomPolicy of [undefined, old.buffer as ArrayBuffer]) {
      const row = { ...saved(room.roomUrl), roomPolicy };
      expect((await savedRoomListEntry(row)).inviteHref).toBeUndefined();
      expect(
        await lookUpLocalRoom(
          id,
          () => here,
          async () => [row],
        ),
      ).toEqual({ kind: "invalid", problem: "outdated" });
    }
  });

  test("after a reload, opens the room the SDK saved under it", async () => {
    const here = memoryStorage();
    const room = await newRoom();
    const id = rememberLocalRoom(
      room.roomUrl,
      policy,
      EVERYTHING_SPECIFIED,
      () => here,
    );
    // A new page knows only what storage and the SDK's saved rooms say.
    const resolved = await lookUpLocalRoom(
      id,
      () => here,
      async () => [saved((await newRoom()).roomUrl), saved(room.roomUrl)],
    );
    expect(resolved).toMatchObject({
      kind: "valid",
      roomUrl: room.roomUrl,
      policy,
      address: "local",
    });
  });

  test("on another device it says so, and on this one a deleted room says so", async () => {
    const unknownId = "A".repeat(22);
    expect(resolveRoomAddress("/r/", `#local.${unknownId}`, "")).toEqual({
      kind: "lookup",
      localId: unknownId,
    });
    expect(
      await lookUpLocalRoom(
        unknownId,
        () => memoryStorage(),
        async () => [],
      ),
    ).toEqual({ kind: "invalid", problem: "unknown-local" });

    const here = memoryStorage();
    const room = await newRoom();
    const id = rememberLocalRoom(
      room.roomUrl,
      policy,
      EVERYTHING_SPECIFIED,
      () => here,
    );
    expect(
      await lookUpLocalRoom(
        id,
        () => here,
        async () => [],
      ),
    ).toEqual({
      kind: "invalid",
      problem: "not-saved",
    });

    expect(inviteProblemWords({ kind: "unknown-local" })).toMatchObject({
      headline: "This address only works on the device it was made on.",
      nextStep: "Ask for the invitation link.",
    });
  });

  test("an address that is not one this app makes is damaged", () => {
    expect(resolveRoomAddress("/r/", "#local.short", "")).toEqual({
      kind: "invalid",
      problem: "malformed",
    });
  });

  test("purging a room, or everything, forgets its address", async () => {
    const here = memoryStorage();
    const kept = await newRoom();
    const purged = await newRoom();
    const keptId = rememberLocalRoom(
      kept.roomUrl,
      policy,
      EVERYTHING_SPECIFIED,
      () => here,
    );
    const purgedId = rememberLocalRoom(
      purged.roomUrl,
      policy,
      EVERYTHING_SPECIFIED,
      () => here,
    );
    const keptReceipt = () =>
      guardReceiptAfterPurge(tryRoomUiTag(kept.roomUrl), () => here);
    const late = guardReceiptAfterPurge(
      tryRoomUiTag(purged.roomUrl),
      () => here,
    );
    const otherRoom = keptReceipt();
    await forgetRoomUiState(here, purged.roomUrl);
    expect(resolveRoomAddress("/r/", "#local." + purgedId, "")).toEqual({
      kind: "lookup",
      localId: purgedId,
    });
    expect(late()).toBe(false);
    expect(otherRoom()).toBe(true);
    const left = JSON.parse(here.getItem(ROOM_ADDRESSES) ?? "{}");
    expect(Object.keys(left)).toEqual([keptId]);
    expect(Object.keys(left)).not.toContain(purgedId);
    const fromAnotherTab = keptReceipt();
    here.removeItem(ROOM_ADDRESSES);
    expect(fromAnotherTab()).toBe(false);
    const afterFullPurge = keptReceipt();
    forgetAllRoomUiState(here);
    expect(afterFullPurge()).toBe(false);
    expect(here.getItem(ROOM_ADDRESSES)).toBeNull();
  });
});

describe("a joined invitation leaves the address only once the room is saved", () => {
  // The SDK holds a room as soon as its join starts, with the id "" until the
  // server assigns one. It saves the room only after that, and writes it after
  // the id has reached the store. A reload or a bookmark of the local address
  // looks among the saved rooms, so until the room is there the address keeps
  // the invitation, and a reload joins from it again.
  const SERVER_ID = "8c1c3a55-6a8f-4c3e-9e2b-2f5d8b4a7c10";
  const settle = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));
  const watch = (
    roomUrl: string,
    roomId: string,
    rooms: (read: number) => Promise<UniqueRoom[]>,
  ) => {
    const seen = { reads: 0, replaced: 0 };
    const cancel = replaceInvitationOnceSaved({
      roomUrl,
      roomId,
      savedRooms: () => rooms(++seen.reads),
      replace: () => {
        seen.replaced++;
      },
      retryMs: 1,
    });
    return { seen, cancel };
  };

  test("held, not saved: the server never answered, the invitation stays", async () => {
    const room = await newRoom();
    const { seen } = watch(room.roomUrl, "", async () => []);
    await settle();
    expect(seen).toEqual({ reads: 0, replaced: 0 });
  });

  test("an id the SDK would not save under is not a saved room either", async () => {
    const room = await newRoom();
    const { seen } = watch(room.roomUrl, "pending", async () => [
      saved(room.roomUrl),
    ]);
    await settle();
    expect(seen).toEqual({ reads: 0, replaced: 0 });
  });

  test("the server's id, not yet written: it waits, then replaces once", async () => {
    const room = await newRoom();
    const other = await newRoom();
    const { seen } = watch(room.roomUrl, SERVER_ID, async (read) =>
      read < 3
        ? [saved(other.roomUrl)]
        : [saved(other.roomUrl), saved(room.roomUrl)],
    );
    await settle();
    // Read until saved, replaced once, and no read after that.
    expect(seen).toEqual({ reads: 3, replaced: 1 });
    await settle();
    expect(seen).toEqual({ reads: 3, replaced: 1 });
  });

  test("saved already: replaced at the first read, once", async () => {
    const room = await newRoom();
    const { seen } = watch(room.roomUrl, SERVER_ID, async () => [
      saved(room.compact),
    ]);
    await settle();
    expect(seen).toEqual({ reads: 1, replaced: 1 });
  });

  test("a failed read is tried again, not taken as saved", async () => {
    const room = await newRoom();
    const { seen } = watch(room.roomUrl, SERVER_ID, async (read) => {
      if (read === 1) throw new Error("storage busy");
      return [saved(room.roomUrl)];
    });
    await settle();
    expect(seen).toEqual({ reads: 2, replaced: 1 });
  });

  test("left before the room is saved: never replaced", async () => {
    const room = await newRoom();
    let written = false;
    const { seen, cancel } = watch(room.roomUrl, SERVER_ID, async () =>
      written ? [saved(room.roomUrl)] : [],
    );
    await settle(5);
    cancel();
    written = true;
    await settle();
    expect(seen.replaced).toBe(0);
  });
});

describe("no code path puts the capability in the address bar", () => {
  test("only the invitation link builder spells an invitation path", () => {
    const sources = (directory: string): string[] =>
      readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
          ? sources(join(directory, entry.name))
          : /\.tsx?$/u.test(entry.name)
            ? [join(directory, entry.name)]
            : [],
      );
    const root = join(import.meta.dir, "..", "src");
    const callers = sources(root)
      .filter((file) => /\broomInvitePath\(/u.test(readFileSync(file, "utf8")))
      .map((file) => file.slice(root.length + 1));
    expect(callers).toEqual(["protocol/roomAccess.ts"]);
  });
});
