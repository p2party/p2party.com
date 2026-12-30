import { expect, test } from "bun:test";
import { DOOR_RECORD_SUITE, type DoorRecord } from "@p2party/rooms";
import { renderToStaticMarkup } from "react-dom/server";
import { closeRoomInvitations } from "../src/lib/closeInvitations";
import { PeerInvitation } from "../src/components/room/PeerInvitation";
import type { PeerRoomSession } from "../src/hooks/usePeerRoomSession";

function fixture() {
  const calls: string[] = [];
  const state = {
    host: "me",
    invitation: "ticket" as string | undefined,
    door: { state: "on", epoch: 1, suite: DOOR_RECORD_SUITE } as DoorRecord,
  };
  const group = {
    contact: { identity: "me" },
    view: () => state,
    cancelInvite: () => {
      calls.push("cancel");
    },
    async setIntroduction(ticket: unknown) {
      calls.push("revoke " + ticket);
      await Promise.resolve();
      state.invitation = undefined;
    },
    async setDoor(on: boolean) {
      calls.push("words " + on);
      state.door = { ...state.door, state: "off", epoch: 2 };
      return null;
    },
  };
  const controls = {
    current: () => true,
    clearCode: () => calls.push("clear code"),
    stopLink: () => calls.push("stop link"),
  };
  return { group, controls, calls, state };
}

test("close the code, link and words in sequence without leaving the room", async () => {
  const { group, controls, calls } = fixture();
  const closeWords = group.setDoor;
  group.setDoor = async (on) => {
    expect(group.view().invitation).toBeUndefined();
    return closeWords(on);
  };
  const report = await closeRoomInvitations(group, controls);
  expect(calls).toEqual([
    "cancel",
    "clear code",
    "revoke null",
    "stop link",
    "words false",
  ]);
  expect(report).toContain("Invitations closed");
});

test("a local code or one-use link needs no room vote when there is no certified link or PIN", async () => {
  const { group, controls, calls, state } = fixture();
  state.invitation = undefined;
  state.door = { ...state.door, state: "off" };
  expect(await closeRoomInvitations(group, controls)).toContain(
    "Invitations closed",
  );
  expect(calls).toEqual(["cancel", "clear code", "stop link"]);
});

test("an unconfirmed link remains visible but the words can still be closed", async () => {
  const { group, controls, calls } = fixture();
  group.setIntroduction = async () => {
    throw Error("No quorum");
  };
  const report = await closeRoomInvitations(group, controls);
  expect(calls).toEqual(["cancel", "clear code", "words false"]);
  expect(report).toContain("Link revocation unconfirmed");
  expect(report).toContain("Words and PIN off");
});

test("a signed admission or an unchanged door record cannot give a false success", async () => {
  const { group, controls, calls } = fixture();
  group.cancelInvite = () => {
    throw Error("Signed");
  };
  group.setDoor = async () => null;
  const report = await closeRoomInvitations(group, controls);
  expect(calls).toEqual(["revoke null", "stop link"]);
  expect(report).not.toContain("Invitations closed");
  expect(report).toContain("pending admission");
  expect(report).toContain("Link off");
  expect(report).toContain("Words and PIN still on");
});

test("a host change during revocation stops the operation", async () => {
  const { group, controls, calls, state } = fixture();
  group.setIntroduction = async () => {
    state.host = "other";
  };
  expect(await closeRoomInvitations(group, controls)).toContain("current host");
  expect(calls).toEqual(["cancel", "clear code"]);
});

test("the host can close remaining words after revoking the link and still sees a partial result", () => {
  const room = {
    isHost: true,
    linkInvitations: true,
    canInvite: true,
    canUseWords: true,
    words: { on: true },
    closeInvitations: () => {},
    invitationReport: "Link off. Words and PIN still on.",
  } as unknown as PeerRoomSession;
  const html = renderToStaticMarkup(<PeerInvitation room={room} />);
  expect(html).toContain("Create a new link");
  expect(html).toContain("Close invitations");
  expect(html).toContain("Words and PIN still on");
});
