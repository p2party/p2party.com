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
  resolveRoomAddress,
} = await import("../src/protocol/localRoomAddress");
const { forgetRoomUiState } = await import("../src/protocol/roomUiKeys");
const { forgetAllRoomUiState, LOCAL_ROOM_ID, ROOM_ADDRESSES } =
  await import("../src/protocol/roomUiStorage");
const { inviteProblemWords } = await import("../src/lib/inviteProblems");
const { immediateRoomPolicy } = await import("../src/protocol/v4");

const newRoom = () => {
  const capability = p2party.generateRoomCapability();
  const compact = p2party.encodeRoomCapabilityBase64Url(capability);
  const roomUrl = p2party.normalizeRoomCapability(compact);
  return { roomUrl, compact };
};
const policy = immediateRoomPolicy("nopin");

/** Everything the storage holds, keys and values, as one string. */
const everything = (storage: MemoryStorage) =>
  [...storage.rows].map(([key, value]) => `${key}=${value}`).join("\n");

const saved = (roomUrl: string): UniqueRoom => ({
  roomUrl,
  roomId: "00000000-0000-4000-8000-000000000000",
  roomPolicy: p2party.encodeRoomPolicyV1(policy).slice().buffer as ArrayBuffer,
  messageCount: 0,
  lastMessageMerkleRoot: "",
  createdAt: 0,
  updatedAt: 0,
});

describe("a room's local address", () => {
  test("is random, stable for one room, and names nothing elsewhere", () => {
    const here = memoryStorage();
    const a = newRoom();
    const b = newRoom();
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

  test("storage holds no spelling of the capability", () => {
    const here = memoryStorage();
    const room = newRoom();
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

  test("opens from this page's memory at once", () => {
    const room = newRoom();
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

  test("after a reload, opens the room the SDK saved under it", async () => {
    const here = memoryStorage();
    const room = newRoom();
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
      async () => [saved(newRoom().roomUrl), saved(room.roomUrl)],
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
    const room = newRoom();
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

  test("purging a room, or everything, forgets its address", () => {
    const here = memoryStorage();
    const kept = newRoom();
    const purged = newRoom();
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
    forgetRoomUiState(here, purged.roomUrl);
    const left = JSON.parse(here.getItem(ROOM_ADDRESSES) ?? "{}");
    expect(Object.keys(left)).toEqual([keptId]);
    expect(Object.keys(left)).not.toContain(purgedId);
    forgetAllRoomUiState(here);
    expect(here.getItem(ROOM_ADDRESSES)).toBeNull();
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
