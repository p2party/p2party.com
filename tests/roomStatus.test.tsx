import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToString } from "react-dom/server";

import RoomStatusBar from "../src/components/room/RoomStatusBar";
import { roomStatus, type RoomStatusInput } from "../src/lib/roomStatus";

const joined: RoomStatusInput = {
  joined: true,
  connected: true,
  verified: true,
  unreachable: false,
  reachable: 0,
  connecting: 0,
  failed: false,
};

describe("the room says where it stands in words", () => {
  test("each state has its sentence", () => {
    expect(roomStatus({ ...joined, joined: false })).toBeNull();
    expect(roomStatus({ ...joined, connected: false })?.text).toBe(
      "Connecting…",
    );
    expect(
      roomStatus({ ...joined, connected: false, unreachable: true })?.text,
    ).toBe("Not connected");
    expect(roomStatus({ ...joined, verified: false })?.text).toBe(
      "Checking in with the server…",
    );
    expect(roomStatus(joined)?.text).toBe("Waiting for others to join");
    expect(roomStatus({ ...joined, failed: true })?.text).toBe(
      "Could not connect to the others",
    );
    expect(roomStatus({ ...joined, reachable: 1 })?.text).toBe(
      "You and 1 other",
    );
    expect(roomStatus({ ...joined, reachable: 2, connecting: 1 })?.text).toBe(
      "You and 2 others · 1 connecting",
    );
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
    expect(chat).not.toMatch(/onClick=\{disconnectFromSignalingServer\}/u);
    expect(chat).not.toMatch(/Waiting for peers|Connected with user/u);
  });
});
