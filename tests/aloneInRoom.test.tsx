import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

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

const { renderToString } = await import("react-dom/server");
const { default: RoomPage } = await import("../src/components/room/RoomPage");
const { COMPOSER_WAITING } =
  await import("../src/components/MessageInput/RoomComposer");
const { peopleHere, roomTitle } = await import("../src/lib/roomPeople");

/** Visible words of rendered markup, tags dropped and entities decoded. */
const words = (html: string): string =>
  html
    .replace(/<!-- -->/gu, "")
    .replace(/<[^>]*>/gu, " ")
    .replace(/&#x27;|&#39;/gu, "'")
    .replace(/&quot;/gu, '"')
    .replace(/&amp;/gu, "&")
    .replace(/\s+/gu, " ")
    .trim();

describe("a room whose creator is alone", () => {
  test("a guest sees one join page with no empty call header or transcript", () => {
    const html = renderToString(
      <RoomPage
        view={{
          key: "",
          name: "Room",
          tabTitle: "Room",
          status: null,
          entryPage: <h1>Join this room</h1>,
          messages: null,
          messageCount: 0,
          messagesLabel: "Messages",
          composer: null,
        }}
      />,
    );
    expect(html).toContain("<h1>Join this room</h1>");
    expect(html).not.toContain("<header");
    expect(html).not.toContain("room-stage");
    expect(html).not.toContain("room-transcript");
  });

  test.each(["Room", "Your room"])(
    "the toolbar omits the generic title %s",
    (name) => {
      const html = renderToString(
        <RoomPage
          view={{
            key: "",
            name,
            tabTitle: name,
            status: { text: "Reconnecting…", tone: "pending" },
            messages: null,
            messageCount: 0,
            messagesLabel: "Messages",
            composer: null,
          }}
        />,
      );
      expect(html).toContain(`<h1 class="sr-only">${name}</h1>`);
      const header = html.match(/<header[^>]*>([\s\S]*?)<\/header>/u)?.[1];
      expect(header).toContain("Reconnecting…");
      expect(header).not.toContain("<h1");
    },
  );

  test("the message box is there with no one to send to, and says why", () => {
    // The room gives the page this: a composer that cannot send.
    const html = renderToString(
      <RoomPage
        view={{
          key: "",
          name: "brave otter",
          tabTitle: roomTitle(0),
          status: { text: "Waiting for others to join", tone: "waiting" },
          messages: null,
          messageCount: 0,
          messagesLabel: "Messages in main",
          composer: {
            canSend: false,
            sendText: () => false,
            sendFiles: () => undefined,
          },
        }}
      />,
    );
    expect(html).toMatch(/<textarea[^>]*aria-label="Message"[^>]*disabled/u);
    expect(words(html)).toContain(COMPOSER_WAITING);
    expect(COMPOSER_WAITING.split(" ").length).toBeLessThanOrEqual(12);
  });

  test("being alone is not counted as one connected peer", () => {
    expect(peopleHere(0)).toBe("Only you");
    expect(peopleHere(1)).toBe("You and 1 other");
    expect(peopleHere(3)).toBe("You and 3 others");

    const sources = (directory: string): string[] =>
      readdirSync(directory, { withFileTypes: true }).flatMap((entry) =>
        entry.isDirectory()
          ? sources(join(directory, entry.name))
          : /\.tsx?$/u.test(entry.name)
            ? [join(directory, entry.name)]
            : [],
      );
    const counting = sources(join(import.meta.dir, "..", "src")).filter(
      (file) => /Connected peers/u.test(readFileSync(file, "utf8")),
    );
    expect(counting).toEqual([]);
  });

  // The tab's title is read where the menus are not: in the tab strip, the
  // window list and history. It used to say "1 peers" to someone alone.
  test("the tab's title counts people the same way, and holds only counts", () => {
    expect(roomTitle(0)).toBe("Room · Only you · p2party");
    expect(roomTitle(1)).toBe("Room · You and 1 other · p2party");
    expect(roomTitle(2)).toBe("Room · You and 2 others · p2party");
    for (const title of [roomTitle(0), roomTitle(1), roomTitle(2)])
      expect(title).not.toMatch(/\bpeers?\b/iu);
  });
});
