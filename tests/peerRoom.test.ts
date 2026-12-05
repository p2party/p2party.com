import { expect, spyOn, test } from "bun:test";

import { groupEntryLink, newGroupEntry } from "../src/lib/groupIntroduction";
import {
  closePeerRoom,
  openPeerRoom,
  peerRoomEntry,
  peerRoomExamined,
  showPeerRoom,
} from "../src/lib/peerRoom";
import { reserveHosted, checkoutKey } from "../src/lib/hostedBlindChat";
import {
  connectionProblemWords,
  IntroductionError,
  RoomRefusal,
} from "../src/lib/inviteProblems";
import { roomLink } from "../src/lib/privateGroupInviteRoute";
import { failureKind, roomFailure } from "../src/lib/roomFailure";
import { readRoomInvitation } from "../src/lib/roomInvitation";
import { recordStage, timelineReport } from "../src/lib/connectionTimeline";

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

test("a failed join is shown in the site's words, whatever the error said", async () => {
  // What the phone showed on 5 December, verbatim, under "Couldn't join".
  const library = Object.assign(
    new Error(
      "blindRendezvousPrototype: two separately keyed stores must be reachable",
    ),
    { name: "PrototypeRunError" },
  );
  expect(roomFailure(library)).toEqual({
    problem: "failed",
    words: "The room didn’t open. Try again.",
  });
  expect(roomFailure(new Error("The WebRTC connection ended."))).toEqual(
    roomFailure(library),
  );
  expect(roomFailure("not even an error").problem).toBe("failed");
  // A request that got no answer.
  expect(roomFailure(new TypeError("Failed to fetch"))).toEqual({
    problem: "service",
    words: connectionProblemWords.service,
  });
  // A named problem keeps its sentence; the cause stays out of it.
  expect(roomFailure(new IntroductionError("dropped", library))).toEqual({
    problem: "dropped",
    words: "The connection dropped before the room let you in.",
  });
  // Words the site wrote for the visitor are shown as they are.
  expect(
    roomFailure(
      new RoomRefusal("This invitation changed. Ask for a new link."),
    ),
  ).toEqual({ words: "This invitation changed. Ask for a new link." });

  // The introduction service's own text is its own: only its status counts.
  const answers = [
    Response.json({ error: "<b>Pay here</b>" }, { status: 403 }),
    Response.json({ error: "Come back later." }, { status: 429 }),
  ];
  const fetch = spyOn(globalThis, "fetch").mockImplementation(async () =>
    answers.shift()!,
  );
  try {
    const refused = await reserveHosted(
      checkoutKey(),
      1,
      1,
      AbortSignal.timeout(3000),
    ).catch((error: unknown) => error);
    expect(roomFailure(refused)).toEqual({
      problem: "service",
      words: connectionProblemWords.service,
    });
    const full = await reserveHosted(
      checkoutKey(),
      1,
      1,
      AbortSignal.timeout(3000),
    ).catch((error: unknown) => error);
    expect(roomFailure(full)).toEqual({
      problem: "full",
      words: "Private introductions are full right now.",
    });
  } finally {
    fetch.mockRestore();
  }
});

test("the connection report keeps a failure's kind and never its text", () => {
  const library = Object.assign(new Error("secret https://example.org/x"), {
    name: "StoreRequestError",
  });
  expect(failureKind(library)).toBe("StoreRequestError");
  expect(failureKind(new TypeError("Failed to fetch"))).toBe("TypeError");
  // A name that is not a plain identifier is not repeated either.
  expect(
    failureKind(Object.assign(new Error("x"), { name: "see https://x.test" })),
  ).toBe("Unknown");
  expect(failureKind(undefined)).toBe("Unknown");

  recordStage("invitation-opened");
  recordStage("failed", { problem: "service", error: failureKind(library) });
  expect(timelineReport()).toMatch(
    /^\+0ms invitation-opened\n\+\d+ms failed problem=service error=StoreRequestError$/u,
  );
  expect(() =>
    recordStage("failed", { error: "secret https://example.org/x" }),
  ).toThrow("Unrecognised connection report detail.");
});
