import { expect, test } from "bun:test";
import {
  appendFileSync,
  cpSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verifyRooms } from "../scripts/roomsIntegrity.mjs";

test("the reviewed Rooms library includes file names, content and declarations", () => {
  const copy = mkdtempSync(join(tmpdir(), "rooms-check-"));
  try {
    cpSync(
      new URL("../node_modules/@p2party/rooms/lib/", import.meta.url),
      copy,
      {
        recursive: true,
      },
    );
    verifyRooms(copy);
    const module = join(copy, "rooms.mjs");
    const moved = join(copy, "other.mjs");
    renameSync(module, moved);
    expect(() => verifyRooms(copy)).toThrow("differs");
    renameSync(moved, module);
    const extra = join(copy, "extra.d.mts");
    writeFileSync(extra, "");
    expect(() => verifyRooms(copy)).toThrow("differs");
    rmSync(extra);
    appendFileSync(module, "\n");
    expect(() => verifyRooms(copy)).toThrow("differs");
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
});
