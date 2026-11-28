import { describe, expect, test } from "bun:test";

// The SDK reads localStorage as it loads. Configurable, and only when nothing
// has stubbed it already: bun runs every test file in one process.
if (!("localStorage" in globalThis))
  Object.defineProperty(globalThis, "localStorage", {
    value: {
      length: 0,
      clear: () => undefined,
      getItem: () => null,
      key: () => null,
      removeItem: () => undefined,
      setItem: () => undefined,
    } satisfies Storage,
    configurable: true,
    writable: true,
  });

const { default: p2party } = await import("p2party");
const { roomPreview } = await import("../src/lib/roomPreview");

const TEXT = p2party.MessageCategory.Text;
const preview = (
  messageCount: number,
  last: Parameters<typeof roomPreview>[0]["last"],
) =>
  roomPreview({
    messageCount,
    last,
    textCategory: TEXT,
    fileName: (name) => name,
  });

describe("the rooms list shows what is true about a room", () => {
  test("a room whose messages this page cannot read shows nothing, not 'No message'", async () => {
    // What the SDK answers for a room that is not loaded in this page, which
    // is every room on a fresh visit to /rooms/.
    const unread = await p2party.readMessage("ab".repeat(32), undefined, false);
    expect(unread.message).toBe("No message");
    expect(preview(3, unread)).toBe("");
    expect(preview(3, undefined)).toBe("");
  });

  test("a text message shows its text, on one line and shortened", () => {
    const text = {
      message: "hello\nthere",
      size: 11,
      filename: "",
      category: TEXT,
    };
    expect(preview(2, text)).toBe("hello there");
    const long = "a".repeat(200);
    const shortened = preview(1, { ...text, message: long, size: 200 });
    expect([...shortened]).toHaveLength(80);
    expect(shortened.endsWith("…")).toBe(true);
    // A real message that happens to read "No message" is still shown.
    expect(preview(1, { ...text, message: "No message", size: 10 })).toBe(
      "No message",
    );
  });

  test("a file shows its name after 'File:'", () => {
    expect(
      preview(1, {
        message: "",
        size: 2048,
        filename: "report.pdf",
        category: p2party.MessageCategory.Document,
      }),
    ).toBe("File: report.pdf");
  });

  test("a room with no messages says so", () => {
    expect(preview(0, undefined)).toBe("No messages yet");
  });
});
