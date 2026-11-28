import { describe, expect, test } from "bun:test";

import {
  advanceAutoConnectAttempt,
  joinNeedsAnswer,
} from "../src/lib/autoConnectGate";
import type { AutoConnectGateInput } from "../src/lib/autoConnectGate";

const ROOM = "ab".repeat(32);
const OTHER_ROOM = "cd".repeat(32);
const base: AutoConnectGateInput = {
  roomUrl: ROOM,
  hasInviteProblem: false,
  pinRequired: false,
  hasPin: false,
  serverAcknowledged: true,
  pressedCancelInConnect: false,
  alertIsOpen: false,
  isConnected: false,
  isEstablishingConnection: false,
  roomHeld: false,
  attemptedRoomUrl: null,
};
// This room's join has started and the socket is up: the socket serves it.
const joined = { roomHeld: true, isConnected: true };

// This is the actual transition used by ChatLayout, exercised across socket
// lifetimes. The SDK alone decides whether a disconnect may be retried.
const step = (
  attemptedRoomUrl: string | null,
  flags: Partial<AutoConnectGateInput> = {},
) => advanceAutoConnectAttempt({ ...base, ...flags, attemptedRoomUrl });

describe("room admission and SDK reconnect ownership", () => {
  test("a fresh room or a reloaded page admits exactly once", () => {
    const first = step(null);
    expect(first).toEqual({ attemptedRoomUrl: ROOM, shouldConnect: true });
    expect(step(first.attemptedRoomUrl).shouldConnect).toBe(false);
    // A reload creates a new layout/ref; remembered consent still permits join.
    expect(step(null).shouldConnect).toBe(true);
  });

  test("a terminal 1008 eviction cannot turn two tabs into competing reconnectors", () => {
    let attempt = step(null).attemptedRoomUrl;
    attempt = step(attempt, joined).attemptedRoomUrl;
    for (let render = 0; render < 20; render++) {
      const afterEviction = step(attempt, { roomHeld: true });
      expect(afterEviction.shouldConnect).toBe(false);
      attempt = afterEviction.attemptedRoomUrl;
    }
  });

  test("the first manual Connect also latches ownership before its socket drops", () => {
    const manualAttempt = step(null, {
      roomHeld: true,
      isEstablishingConnection: true,
    });
    expect(manualAttempt).toEqual({
      attemptedRoomUrl: ROOM,
      shouldConnect: false,
    });
    expect(
      step(manualAttempt.attemptedRoomUrl, { roomHeld: true }).shouldConnect,
    ).toBe(false);
    const alreadyConnected = step(null, joined);
    expect(
      step(alreadyConnected.attemptedRoomUrl, { roomHeld: true }).shouldConnect,
    ).toBe(false);
  });

  test("transient failures leave every reconnect delay and retry to the SDK", () => {
    let attempt = step(null).attemptedRoomUrl;
    for (const isEstablishingConnection of [
      true,
      false,
      true,
      false,
      true,
      false,
    ]) {
      const next = step(attempt, { roomHeld: true, isEstablishingConnection });
      expect(next.shouldConnect).toBe(false);
      expect(next.attemptedRoomUrl).toBe(ROOM);
      attempt = next.attemptedRoomUrl;
    }
    expect(step(attempt, joined).shouldConnect).toBe(false);
  });

  test("a deliberate retry dialog releases admission while preventing an automatic join", () => {
    const dialog = step(ROOM, { alertIsOpen: true });
    expect(dialog).toEqual({ attemptedRoomUrl: null, shouldConnect: false });
    expect(step(dialog.attemptedRoomUrl).shouldConnect).toBe(true);
    const dismissed = step(ROOM, { pressedCancelInConnect: true });
    expect(dismissed).toEqual({ attemptedRoomUrl: null, shouldConnect: false });
  });

  test("opening a different room does not inherit the prior room admission", () => {
    expect(step(ROOM, { roomUrl: OTHER_ROOM })).toEqual({
      attemptedRoomUrl: OTHER_ROOM,
      shouldConnect: true,
    });
  });

  // One socket carries every room this tab has joined. Another room opened
  // in the same tab -- from a link, or from the rooms list -- finds the socket
  // already up, serving the first room; it is joined over it all the same.
  // Nothing else would join it: a known server and no PIN mean no dialog.
  test("a second room opened while the first room's socket is up is joined over it", () => {
    const first = step(null);
    const serving = step(first.attemptedRoomUrl, joined);
    expect(serving.shouldConnect).toBe(false);
    const second = step(serving.attemptedRoomUrl, {
      roomUrl: OTHER_ROOM,
      isConnected: true,
    });
    expect(second).toEqual({
      attemptedRoomUrl: OTHER_ROOM,
      shouldConnect: true,
    });
    // While its join is under way it is not joined twice.
    expect(
      step(second.attemptedRoomUrl, { roomUrl: OTHER_ROOM, isConnected: true })
        .shouldConnect,
    ).toBe(false);
    // Back in the first room, still joined over the same socket.
    expect(step(OTHER_ROOM, joined)).toEqual({
      attemptedRoomUrl: ROOM,
      shouldConnect: false,
    });
  });

  test("a room left and joined again connects although the SDK still holds it", () => {
    // Leave room: the dialog flag is set and the socket closes.
    const left = step(ROOM, { roomHeld: true, pressedCancelInConnect: true });
    expect(left).toEqual({ attemptedRoomUrl: null, shouldConnect: false });
    // Join this room: the flag is cleared and the room is joined again.
    expect(step(left.attemptedRoomUrl, { roomHeld: true })).toEqual({
      attemptedRoomUrl: ROOM,
      shouldConnect: true,
    });
  });

  test("a PIN invitation waits for its PIN", () => {
    expect(step(null, { pinRequired: true }).shouldConnect).toBe(false);
    expect(step(null, { pinRequired: true, hasPin: true }).shouldConnect).toBe(
      true,
    );
  });

  test("missing rooms, rejected invitations and open dialogs never admit", () => {
    for (const flags of [
      { roomUrl: undefined },
      { roomUrl: "" },
      { hasInviteProblem: true },
      { alertIsOpen: true },
      { pressedCancelInConnect: true },
    ])
      expect(step(null, flags).shouldConnect).toBe(false);
  });

  test("a server this browser was never told about waits for the visitor", () => {
    expect(step(null, { serverAcknowledged: false }).shouldConnect).toBe(false);
    expect(
      step(null, { serverAcknowledged: false, pinRequired: true, hasPin: true })
        .shouldConnect,
    ).toBe(false);
  });
});

describe("joining asks only when it must", () => {
  test("the creator of a room walks in: told about the server, no PIN to ask", () => {
    expect(
      joinNeedsAnswer({
        pinRequired: false,
        hasPin: false,
        serverAcknowledged: true,
      }),
    ).toBe(false);
    // A PIN room's creator typed the PIN when making it; it is in memory.
    expect(
      joinNeedsAnswer({
        pinRequired: true,
        hasPin: true,
        serverAcknowledged: true,
      }),
    ).toBe(false);
  });

  test("a missing PIN or an unknown server asks", () => {
    expect(
      joinNeedsAnswer({
        pinRequired: true,
        hasPin: false,
        serverAcknowledged: true,
      }),
    ).toBe(true);
    expect(
      joinNeedsAnswer({
        pinRequired: false,
        hasPin: false,
        serverAcknowledged: false,
      }),
    ).toBe(true);
  });
});
