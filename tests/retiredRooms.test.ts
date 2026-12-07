import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { forgetRetiredHandoffs } from "../src/lib/retiredHandoffs";
import { GROUP_HANDOFF_KEY } from "@p2party/rooms";
import { dirname, join, relative, resolve } from "node:path";

import {
  dismissRetiredSavedRooms,
  forgetRetiredRooms,
  RETIRED_SAVED_ROOMS,
  retiredSavedRooms,
} from "../src/lib/retiredRooms";

const memoryStorage = (initial: Record<string, string> = {}) => {
  const rows = new Map(Object.entries(initial));
  const storage: Storage = {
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
  return { rows, storage };
};

/** What words-and-PIN rooms left behind, keyed the ways they wrote it. */
const RETIRED = {
  ["alertIsOpenInRoom" + "ab".repeat(32)]: "true",
  ["pressedCancelButtonInRoom:" + "a".repeat(32)]: "true",
  "p2party.room-name.0123": "brave otter",
  "p2party.shared-room-name.0123": "brave otter",
  "unconfirmedDelivery:0123": "[]",
  roomAddresses: "{}",
  "savedRoomCount.v2": "3",
  signalingServerUrl: '"wss://signaling.p2party.com/ws"',
  stunServerUrls: "[]",
  percentageFilledChunk: "90",
  chunksToSplitMessage: "1",
  "namedRoomServerConsent.v1": "[]",
  "namedRoomServerConsent.v2": '["wss://signaling.p2party.com/ws"]',
  signalingServersAcknowledged: "[]",
};

/** What the rooms kept by their members, and the rest of the site, keep. */
const KEPT = {
  "p2party.room-connection.v1": "auto",
  "p2party.private-group.recovery.v1": "on",
  "p2party.serverConsent.v1": '["https://validator-1.p2party.com"]',
  theme: "dark",
};

describe("what words-and-PIN rooms stored is removed", () => {
  test("every retired key goes, and nothing else", () => {
    const local = memoryStorage({ ...RETIRED, ...KEPT });
    forgetRetiredRooms(() => local.storage);
    expect(Object.fromEntries(local.rows)).toEqual({
      ...KEPT,
      [RETIRED_SAVED_ROOMS]: "1",
    });
  });

  test("a tab's reload records from earlier rooms are the SDK's", () => {
    const tab = memoryStorage({
      "p2party.roomReload.v1": "{}",
      "p2party.groupReload.v3": "{}",
      [GROUP_HANDOFF_KEY]: "{}",
    });
    expect(forgetRetiredHandoffs(() => tab.storage)).toBe(true);
    expect([...tab.rows.keys()]).toEqual([GROUP_HANDOFF_KEY]);
    expect(forgetRetiredHandoffs(() => tab.storage)).toBe(false);
  });

  test("saved rooms leave a mark until the Rooms page has said so", () => {
    const listened: string[] = [];
    // The page's window, for its event; other files need none.
    const page = globalThis as { window?: EventTarget };
    const hadWindow = "window" in page;
    page.window ??= new EventTarget();
    const listener = (event: Event) => listened.push(event.type);
    page.window.addEventListener(RETIRED_SAVED_ROOMS, listener);
    try {
      for (const saved of [
        {
          roomAddresses: '{"' + "a".repeat(22) + '":"' + "0".repeat(64) + '"}',
        },
        { "savedRoomCount.v2": "2" },
      ]) {
        const local = memoryStorage(saved);
        forgetRetiredRooms(() => local.storage);
        expect(retiredSavedRooms(() => local.storage)).toBe(true);
        dismissRetiredSavedRooms(() => local.storage);
        expect(retiredSavedRooms(() => local.storage)).toBe(false);
        expect(local.rows.size).toBe(0);
      }
      const none = memoryStorage({
        roomAddresses: "{}",
        "savedRoomCount.v2": "0",
      });
      forgetRetiredRooms(() => none.storage);
      expect(retiredSavedRooms(() => none.storage)).toBe(false);
      expect(listened).toEqual([RETIRED_SAVED_ROOMS, RETIRED_SAVED_ROOMS]);
    } finally {
      page.window.removeEventListener(RETIRED_SAVED_ROOMS, listener);
      if (!hadWindow) delete page.window;
    }
  });

  test("it is safe where storage is unavailable or throws", () => {
    const insecure = () => {
      throw new DOMException("The operation is insecure.", "SecurityError");
    };
    expect(() => forgetRetiredRooms(insecure)).not.toThrow();
    for (const method of ["key", "removeItem"] as const) {
      const local = memoryStorage(RETIRED);
      local.storage[method] = insecure;
      expect(() => forgetRetiredRooms(() => local.storage)).not.toThrow();
    }
  });

  test("the entry runs it on every route, before anything renders", () => {
    const entry = readFileSync(
      join(import.meta.dir, "..", "src", "main.tsx"),
      "utf8",
    );
    const call = entry.indexOf("\nforgetRetiredRooms(");
    expect(call).toBeGreaterThan(-1);
    expect(call).toBeLessThan(entry.indexOf("const boot"));
    expect(call).toBeLessThan(entry.indexOf("void boot()"));
  });

  test("its module imports nothing, so every page can carry it", () => {
    const srcRoot = join(import.meta.dir, "..", "src");
    const statement =
      /(?:^|[\n;])\s*(?:import|export)\s+(?!type\s)(?:[^'"()]*?\s+from\s+)?["']([^"']+)["']/gu;
    const reached = new Set<string>();
    const visit = (file: string) => {
      if (reached.has(file)) return;
      reached.add(file);
      for (const [, specifier] of readFileSync(file, "utf8").matchAll(
        statement,
      )) {
        const base = resolve(dirname(file), specifier);
        const target = [base + ".ts", base + ".tsx"].find(existsSync);
        if (!specifier.startsWith(".") || target === undefined)
          reached.add(specifier);
        else visit(target);
      }
    };
    visit(join(srcRoot, "lib", "retiredRooms.ts"));
    expect([...reached].map((file) => relative(srcRoot, file))).toEqual([
      "lib/retiredRooms.ts",
    ]);
  });
});
