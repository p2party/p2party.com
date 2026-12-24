import { expect, mock, test } from "bun:test";

import {
  BLIND_GROUP_INVITE_PREFIX,
  groupEntryLink,
  newGroupEntry,
  IntroductionError,
} from "@p2party/rooms";
import { describeProblem } from "../src/lib/roomWords";
import {
  closePeerRoom,
  hidePeerRoomPage,
  openPeerRoom,
  peerRoomEntry,
  peerRoomExamined,
  showPeerRoom,
} from "../src/lib/peerRoom";
import { RoomRefusal } from "../src/lib/inviteProblems";
import {
  pastedInviteFragment,
  protocolRoomFragment,
  roomLink,
} from "../src/lib/roomRoutes";
import { pagesForPath } from "../src/pages/routeTable";
import { endWords, roomFailure } from "../src/lib/roomFailure";
import { readRoomInvitation } from "../src/lib/roomInvitation";
import { roomWords } from "../src/lib/roomWordCompletion";

import type { RoomView } from "../src/lib/roomView";

const view = (name: string): RoomView => ({
  key: name,
  name,
  tabTitle: "Room · p2party",
  status: null,
  messages: null,
  messageCount: 0,
  messagesLabel: "Messages in this room",
  composer: null,
});

test("a room link is read on the device as the room it invites to", () => {
  const entry = newGroupEntry("a".repeat(32), "b".repeat(64), true);
  const link = groupEntryLink(entry);
  const shared = roomLink(link);
  expect(new URL(shared).pathname).toBe("/r/");
  const legacy = link.replace("/#" + BLIND_GROUP_INVITE_PREFIX, "/r/#invite=");
  expect(new URL(shared).hash.startsWith("#invite=1.")).toBe(true);
  expect(shared.length).toBeLessThan(legacy.length);
  for (const text of [
    link,
    shared,
    legacy,
    new URL(link).hash,
    new URL(shared).hash,
    new URL(legacy).hash,
  ])
    expect(readRoomInvitation(text, false)).toEqual({ kind: "link", entry });
  expect(protocolRoomFragment(new URL(shared).hash)).toBe(new URL(link).hash);
  // The saved client has no introduction servers to follow a link with.
  expect(() => readRoomInvitation(link, true)).toThrow(
    "Room links open on p2party.com.",
  );
});

test("short invitations retain the SDK's origin, path and credential restrictions", () => {
  const link = roomLink(
    groupEntryLink(newGroupEntry("a".repeat(32), "b".repeat(64), true)),
  );
  expect(pastedInviteFragment(link)).toBe(
    protocolRoomFragment(new URL(link).hash),
  );
  for (const changed of [
    link.replace("p2party.com", "elsewhere.example"),
    link.replace("https://", "https://user@"),
    link.replace("/r/", "/rooms/"),
    link.replace("/r/", "/r/?secret=exposed"),
  ])
    expect(pastedInviteFragment(changed)).toBeUndefined();
  expect(() =>
    readRoomInvitation("#invite=not-an-invitation", false),
  ).toThrow();
});

test("only the unified room route resolves to room components", () => {
  for (const path of ["/r", "/r/", "/r/index.html"])
    expect(pagesForPath(path)).toEqual(["ChatLayout", "Chat"]);
  for (const path of ["/rooms", "/rooms/", "/rooms/index.html"])
    expect(pagesForPath(path)).toEqual(["NotFound"]);
});

test("a link in an earlier room format is recognised as retired, and nothing else is read", () => {
  for (const offline of [false, true])
    for (const retired of [
      "#p2party-private-group-v5." + "A".repeat(64),
      "#p2party-group-blind-v3." + "B".repeat(64),
      "#p2party-group-blind-v4." + "B".repeat(64),
      "https://p2party.com/r/#p2party-group-blind-v4." + "B".repeat(64),
    ])
      expect(readRoomInvitation(retired, offline)).toEqual({
        kind: "retired",
      });
  for (const text of [
    "",
    "hello",
    "https://example.org/#" + BLIND_GROUP_INVITE_PREFIX + "x",
  ])
    expect(() => readRoomInvitation(text, false)).toThrow(
      "Paste the complete invitation.",
    );
});

test("a words-and-PIN room's link reads as retired, wherever it is opened or pasted", () => {
  const capability = "A".repeat(43);
  for (const offline of [false, true])
    for (const retired of [
      "https://p2party.com/r#v5." + capability,
      "https://p2party.com/r/#v5." + capability,
      " https://p2party.com/r#v4." + capability + " ",
      "#v5." + capability,
      "https://p2party.com/r/#local." + "0f".repeat(16),
      "https://p2party.com/rooms/#name-v3=brave-otter",
    ])
      expect(readRoomInvitation(retired, offline)).toEqual({
        kind: "retired",
      });
  // Another site's address in that shape is not ours to read.
  expect(() =>
    readRoomInvitation("https://example.org/r#v5." + capability, false),
  ).toThrow("Paste the complete invitation.");
});

test("a room's words are read the way they are typed, then joined by spaces", () => {
  expect(roomWords("Brave-Otter")).toEqual(["brave", "otter"]);
  expect(roomWords("  ＢＲＡＶＥ\u2010otter_ ")).toEqual(["brave", "otter"]);
  expect(roomWords("one  two\tthree four").join(" ")).toBe(
    "one two three four",
  );
  expect(roomWords("")).toEqual([]);
});

test("the tab holds one room, and only that room's session says what it shows", () => {
  // An address that names no room is marked as looked at, once.
  peerRoomExamined();
  const looked = peerRoomEntry();
  expect(looked).toEqual({ request: null, examined: true });
  peerRoomExamined();
  expect(peerRoomEntry()).toBe(looked);

  openPeerRoom({ kind: "create" });
  const first = peerRoomEntry().request!;
  expect(first).toMatchObject({ kind: "create" });
  showPeerRoom(first.id, { view: view("first") });

  // A second room replaces the first, whose late words are dropped.
  openPeerRoom({
    kind: "join",
    fragment: "#" + BLIND_GROUP_INVITE_PREFIX + "x",
  });
  const second = peerRoomEntry().request!;
  expect(second.id).not.toBe(first.id);
  const held = peerRoomEntry();
  showPeerRoom(first.id, { view: view("stale") });
  // What a room shows changes without replacing which room is open.
  showPeerRoom(second.id, { view: view("second") });
  expect(peerRoomEntry()).toBe(held);

  closePeerRoom();
  expect(peerRoomEntry()).toEqual({ request: null, examined: true });
});

test("a room's words open the room page in memory, never in the address", () => {
  openPeerRoom({
    kind: "door",
    name: "brave otter",
    pin: "one two three four",
  });
  expect(peerRoomEntry().request).toMatchObject({
    kind: "door",
    name: "brave otter",
    pin: "one two three four",
  });
  closePeerRoom();
});

test("browsing stops outgoing and pending capture without leaving the room", () => {
  openPeerRoom({ kind: "create" });
  const entry = peerRoomEntry();
  const leave = mock(async () => true);
  const setEnabled = mock(async () => {});
  const calls = {
    session: {
      snapshot: () => ({ audio: true, video: false, pending: ["video"] }),
      setEnabled,
    },
  } as unknown as RoomView["calls"];
  try {
    showPeerRoom(entry.request!.id, {
      view: { ...view("host"), calls },
      leave,
    });
    hidePeerRoomPage();
    expect(setEnabled.mock.calls).toEqual([
      ["audio", false],
      ["video", false],
    ]);
    expect(leave).not.toHaveBeenCalled();
    expect(peerRoomEntry()).toBe(entry);
  } finally {
    closePeerRoom();
  }
});

test("browsing away from an unjoined preview dismisses it", () => {
  openPeerRoom({ kind: "join", fragment: "#invite=bad" });
  showPeerRoom(peerRoomEntry().request!.id, { view: view("preview") });
  hidePeerRoomPage();
  expect(peerRoomEntry().request).toBeNull();
});

test("a failed join is shown in the page's words for an end, whatever the error said", () => {
  // What the phone showed on 5 December, verbatim, under "Couldn't join".
  const library = Object.assign(
    new Error(
      "blindRendezvousPrototype: two separately keyed stores must be reachable",
    ),
    { name: "PrototypeRunError" },
  );
  const failed = roomFailure(library);
  expect(failed.words).not.toContain("blindRendezvous");
  expect(failed).toEqual({
    problem: describeProblem(library).problem,
    words: endWords(describeProblem(library).problem),
    retry: describeProblem(library).retry,
  });
  // A named problem keeps the one end sentence the page has for it.
  expect(roomFailure(new IntroductionError("link", library))).toEqual({
    problem: "link",
    words: endWords("link"),
    retry: describeProblem(new IntroductionError("link")).retry,
  });
  // Words the site wrote for the visitor are shown as they are.
  expect(
    roomFailure(
      new RoomRefusal("This room link changed. Ask the host for a new link."),
    ),
  ).toEqual({
    words: "This room link changed. Ask the host for a new link.",
    retry: false,
  });
});
