import { describe, expect, test } from "bun:test";

import {
  forgetSavedRoomCount,
  readSavedRoomCount,
  refreshSavedRoomCount,
  SAVED_ROOM_COUNT_KEY,
  writeSavedRoomCount,
} from "../src/lib/savedRoomCount";

const memory = () => {
  const values = new Map<string, string>();
  const storage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  } as unknown as Storage;
  return { values, storage: () => storage };
};

describe("the landing page's saved-room count", () => {
  test("is what the room pages last wrote, and nothing before that", async () => {
    const { values, storage } = memory();
    expect(readSavedRoomCount(storage)).toBeNull();
    await refreshSavedRoomCount(async () => [1, 2, 3], storage);
    expect(values.get(SAVED_ROOM_COUNT_KEY)).toBe("3");
    expect(readSavedRoomCount(storage)).toBe(3);
    writeSavedRoomCount(0, storage);
    expect(readSavedRoomCount(storage)).toBe(0);
    forgetSavedRoomCount(storage);
    expect(readSavedRoomCount(storage)).toBeNull();
  });

  test("a failed count keeps the last one, and a malformed one reads as none", async () => {
    const { values, storage } = memory();
    writeSavedRoomCount(2, storage);
    await refreshSavedRoomCount(async () => {
      throw new Error("IndexedDB blocked");
    }, storage);
    expect(readSavedRoomCount(storage)).toBe(2);
    values.set(SAVED_ROOM_COUNT_KEY, "-1");
    expect(readSavedRoomCount(storage)).toBeNull();
    values.set(SAVED_ROOM_COUNT_KEY, "2e3");
    expect(readSavedRoomCount(storage)).toBeNull();
  });

  test("blocked storage reads as none and writes nothing", () => {
    const blocked = () => {
      throw new Error("SecurityError");
    };
    expect(readSavedRoomCount(blocked)).toBeNull();
    expect(() => writeSavedRoomCount(1, blocked)).not.toThrow();
  });
});
