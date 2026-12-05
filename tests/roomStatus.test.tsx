import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToString } from "react-dom/server";

import RoomStatusBar from "../src/components/room/RoomStatusBar";
import { roomStatus } from "../src/lib/roomStatus";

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
