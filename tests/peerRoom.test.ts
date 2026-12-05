import { expect, test } from "bun:test";

import {
  groupEntryLink,
  newGroupEntry,
  connectionProblemWords,
  describeProblem,
  IntroductionError,
} from "p2party/room";
import {
  closePeerRoom,
  openPeerRoom,
  peerRoomEntry,
  peerRoomExamined,
  showPeerRoom,
} from "../src/lib/peerRoom";
import { RoomRefusal } from "../src/lib/inviteProblems";
import { roomLink } from "../src/lib/roomRoutes";
import { roomFailure } from "../src/lib/roomFailure";
import { readRoomInvitation } from "../src/lib/roomInvitation";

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
  for (const text of [link, roomLink(link), new URL(link).hash])
    expect(readRoomInvitation(text, false)).toEqual({ kind: "link", entry });
  // The saved client has no introduction servers to follow a link with.
  expect(() => readRoomInvitation(link, true)).toThrow(
    "Room links open on p2party.com.",
  );
});

test("a link in an earlier room format is recognised as retired, and nothing else is read", () => {
  for (const offline of [false, true])
    for (const retired of [
      "#p2party-private-group-v5." + "A".repeat(64),
      "#p2party-group-blind-v3." + "B".repeat(64),
    ])
      expect(readRoomInvitation(retired, offline)).toEqual({
        kind: "retired",
      });
  for (const text of [
    "",
    "hello",
    "https://example.org/#p2party-group-blind-v4.x",
  ])
    expect(() => readRoomInvitation(text, false)).toThrow(
      "Paste the complete invitation.",
    );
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
  openPeerRoom({ kind: "join", fragment: "#p2party-group-blind-v4.x" });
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

test("a failed join is shown in the SDK's words, whatever the error said", () => {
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
    words: describeProblem(library).message,
    retry: describeProblem(library).retry,
  });
  // A named problem keeps the one sentence the SDK has for it.
  expect(roomFailure(new IntroductionError("link", library))).toEqual({
    problem: "link",
    words: connectionProblemWords.link,
    retry: describeProblem(new IntroductionError("link")).retry,
  });
  // Words the site wrote for the visitor are shown as they are.
  expect(
    roomFailure(
      new RoomRefusal("This invitation changed. Ask for a new link."),
    ),
  ).toEqual({
    words: "This invitation changed. Ask for a new link.",
    retry: false,
  });
});
