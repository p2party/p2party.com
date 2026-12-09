import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToString } from "react-dom/server";

import RoomStatusBar from "../src/components/room/RoomStatusBar";
import { liveRoomStatus, roomStatus } from "../src/lib/roomStatus";

describe("the room says where it stands in words", () => {
  test("alone, then with others", () => {
    expect(roomStatus(0)).toEqual({
      text: "Waiting for others to join",
      tone: "waiting",
    });
    expect(roomStatus(1)).toEqual({ text: "You and 1 other", tone: "good" });
    expect(roomStatus(2)?.text).toBe("You and 2 others");
  });
});

describe("a host that lost its room does not say it hosts", () => {
  const room = {
    isHost: true,
    reachable: 0,
    members: 3,
    reconnecting: true,
    recoveringCount: 0,
    checkingHead: false,
  };
  test("alone beside paused seats, it hosts", () => {
    expect(liveRoomStatus(room)).toEqual({
      text: "You are the host",
      tone: "good",
    });
  });
  test("with members it is looking for, it reconnects", () => {
    expect(liveRoomStatus({ ...room, recoveringCount: 2 })).toEqual({
      text: "Reconnecting…",
      tone: "pending",
    });
    expect(
      liveRoomStatus({ ...room, recoveringCount: 2, recoveryStage: "door" }),
    ).toEqual({ text: "Contacting the room…", tone: "pending" });
  });
  test("back from a reload and not yet confirmed, it reconnects", () => {
    expect(liveRoomStatus({ ...room, checkingHead: true }).tone).toBe(
      "pending",
    );
  });
  test("a member reads as before", () => {
    const member = { ...room, isHost: false, reconnecting: false };
    expect(liveRoomStatus({ ...member, reachable: 2 }).text).toBe(
      "You and 2 others",
    );
    expect(
      liveRoomStatus({ ...member, reachable: 1, recoveringCount: 1 }).text,
    ).toBe("1 connected · 1 reconnecting");
  });
});

describe("a status is not a button", () => {
  const html = renderToString(
    <RoomStatusBar
      status={{ text: "Waiting for others to join", tone: "waiting" }}
      onLeave={() => undefined}
    />,
  );

  test("the state is announced politely and cannot be clicked or focused", () => {
    const statusElement = /<p[^>]*role="status"[^>]*>/u.exec(html)?.[0] ?? "";
    expect(statusElement).toContain('aria-live="polite"');
    expect(statusElement).not.toContain("tabindex");
    expect(html).toContain("Waiting for others to join");
    expect(html).not.toContain('role="button"');
  });

  test("leaving is its own labelled button", () => {
    const buttons = [...html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/gu)];
    expect(buttons).toHaveLength(1);
    expect(buttons[0][1].replace(/<[^>]*>/gu, "").trim()).toBe("Leave room");
  });

  test("the room view has no status badge that disconnects", () => {
    const chat = readFileSync(
      join(import.meta.dir, "..", "src", "pages", "chat.tsx"),
      "utf8",
    );
    expect(chat).not.toMatch(/role=['"]button['"]/u);
    expect(chat).not.toMatch(/Waiting for peers|Connected with user/u);
  });
});
