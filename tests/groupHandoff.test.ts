import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  GROUP_HANDOFF_KEY,
  ROLLING_VERSION,
  groupEntryLink,
  newGroupEntry,
} from "@p2party/rooms";
import { roomLink } from "../src/lib/roomRoutes";
import type { GroupReload } from "@p2party/rooms";

import {
  dropGroupHandoff,
  saveGroupHandoff,
  takeGroupHandoff,
} from "../src/lib/groupHandoff";

const restore: (() => void)[] = [];
function global(key: string, value: unknown) {
  const before = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, { configurable: true, value });
  restore.push(() => {
    if (before) Object.defineProperty(globalThis, key, before);
    else Reflect.deleteProperty(globalThis, key);
  });
}
const rows = new Map<string, string>();
beforeEach(() => {
  rows.clear();
  global("sessionStorage", {
    getItem: (key: string) => rows.get(key) ?? null,
    setItem: (key: string, value: string) => void rows.set(key, value),
    removeItem: (key: string) => void rows.delete(key),
  });
  global("location", { pathname: "/r/", search: "", hash: "" });
  // A reload of the same address, in a browser without the Navigation API.
  global("window", { history: { state: null } });
  global("performance", { navigation: { type: 1 } });
});
afterEach(() => {
  while (restore.length) restore.pop()!();
});

/** A vault as the page sees it: `snapshot` adds the claim that opens it. */
const vault = (id: string, claim: string) =>
  ({
    snapshot: (state: object) => ({
      ...state,
      id,
      claim,
      key: "ab".repeat(32),
      expires: Date.now() + 60_000,
    }),
  }) as unknown as GroupReload;
const room = {
  state: { version: ROLLING_VERSION, groupId: "group" },
  discovery: "blind",
  recovery: true,
  lookup: false,
  inviterOnly: false,
} as unknown as Parameters<typeof saveGroupHandoff>[1];
const kept = () => {
  const raw = rows.get(GROUP_HANDOFF_KEY);
  return raw ? (JSON.parse(raw) as { id: string; claim: string }) : undefined;
};

test("a record stays for a second reload, and one document opens it once", () => {
  expect(saveGroupHandoff(vault("tab", "first"), room)).toBe(true);

  const taken = takeGroupHandoff("");
  expect(taken).toMatchObject({ id: "tab", claim: "first" });
  // Still there: a reload before the room is back finds it again.
  expect(kept()).toMatchObject({ id: "tab", claim: "first" });
  // A later look at the address in this document does not open it twice.
  expect(takeGroupHandoff("")).toBeUndefined();

  // Opening the vault spent the claim; the record is renewed under the new
  // one, for the next document only.
  expect(saveGroupHandoff(vault("tab", "second"), room, true)).toBe(true);
  expect(kept()).toMatchObject({ id: "tab", claim: "second" });
  expect(takeGroupHandoff("")).toBeUndefined();

  // Leaving the page saves the room afresh: coming back takes it once more.
  expect(saveGroupHandoff(vault("tab", "third"), room)).toBe(true);
  expect(takeGroupHandoff("")).toMatchObject({ id: "tab", claim: "third" });
});

test("a vault closed for good takes its record with it", () => {
  saveGroupHandoff(vault("gone", "claim"), room);
  saveGroupHandoff(vault("stays", "claim"), room);
  dropGroupHandoff("gone");
  expect(kept()).toMatchObject({ id: "stays" });
  dropGroupHandoff("stays");
  expect(rows.has(GROUP_HANDOFF_KEY)).toBe(false);
  expect(takeGroupHandoff("")).toBeUndefined();
});

test("a short invitation finds the certified reload claim only in its owning tab", () => {
  const link = groupEntryLink(
    newGroupEntry("a".repeat(32), "b".repeat(64), true),
  );
  const fragment = new URL(roomLink(link)).hash;
  const joining = {
    ...room,
    joining: { version: ROLLING_VERSION, link, until: Date.now() + 60_000 },
  };
  global("window", { history: { state: { roomGuestAddress: true } } });
  expect(saveGroupHandoff(vault("short-link", "claim"), joining)).toBe(true);
  global("performance", { navigation: { type: 0 } });
  expect(takeGroupHandoff(fragment)).toBeUndefined();
  global("performance", { navigation: { type: 1 } });
  expect(takeGroupHandoff(fragment)).toMatchObject({ id: "short-link" });
});
