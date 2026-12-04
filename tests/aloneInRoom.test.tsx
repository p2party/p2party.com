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
const { StaticRouter } = await import("react-router");
const { Provider } = await import("react-redux");
const { default: p2party } = await import("p2party");
const { RoomInviteProvider } = await import("../src/hooks/useRoomInvite");
const { default: InvitePanel } =
  await import("../src/components/room/InvitePanel");
const { default: MessageInput, COMPOSER_WAITING } =
  await import("../src/components/MessageInput");
const { ShareRoomWords } = await import("../src/components/alerts/QRCodeAlert");
const { INVITE_FRAGMENT, INVITE_PIN, INVITE_WHO } =
  await import("../src/lib/inviteWords");
const { peopleHere, roomTitle } = await import("../src/lib/roomPeople");
const { immediateRoomPolicy } = await import("../src/protocol/v4");

const LINK =
  "https://p2party.com/r#v5.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";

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

const buttons = (html: string): string[] =>
  [...html.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/gu)].map(([, inner]) =>
    words(inner),
  );

describe("a room whose creator is alone", () => {
  test("says the room is ready and gives the link, a Copy button and space for the QR code", () => {
    const html = renderToString(
      <InvitePanel inviteUrl={LINK} pinRequired={false} canShare={false} />,
    );
    expect(words(html)).toContain("Your room is ready");
    expect(INVITE_WHO).toBe(
      "Send this link to the people you want to talk to. Anyone with the link can join.",
    );
    expect(words(html)).toContain(INVITE_WHO);
    expect(html).toContain(`value="${LINK}"`);
    expect(html).toMatch(/<label[^>]*>Invitation link<\/label>/u);
    expect(buttons(html)).toEqual(["Show 24 invite words", "Copy link"]);
    expect(html).toMatch(/<canvas[^>]*role="img"[^>]*aria-hidden="true"/u);
  });

  test("offers Share only where the browser can share", () => {
    const html = renderToString(
      <InvitePanel inviteUrl={LINK} pinRequired={false} canShare />,
    );
    expect(buttons(html)).toEqual([
      "Show 24 invite words",
      "Copy link",
      "Share",
    ]);
  });

  test("a PIN room's panel says the PIN travels separately", () => {
    const html = renderToString(
      <InvitePanel inviteUrl={LINK} pinRequired canShare={false} />,
    );
    expect(words(html)).toContain(INVITE_PIN);
  });

  test("the message box is there with no one to send to, and says why", () => {
    const html = renderToString(
      <StaticRouter location='/r/'>
        <Provider store={p2party.store}>
          <RoomInviteProvider>
            <MessageInput handleFiles={() => undefined} onSend={() => false} />
          </RoomInviteProvider>
        </Provider>
      </StaticRouter>,
    );
    expect(html).toMatch(/<textarea[^>]*aria-label="Message"[^>]*disabled/u);
    expect(words(html)).toContain(COMPOSER_WAITING);
    expect(COMPOSER_WAITING.split(" ").length).toBeLessThanOrEqual(12);
  });

  test("being alone is not counted as one connected peer", () => {
    expect(peopleHere(0, 0)).toBe("Only you");
    expect(peopleHere(0, 1)).toBe("Only you · 1 connecting");
    expect(peopleHere(1, 0)).toBe("You and 1 other");
    expect(peopleHere(3, 2)).toBe("You and 3 others · 2 connecting");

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
    expect(roomTitle(0, 0)).toBe("Room · Only you · p2party");
    expect(roomTitle(1, 0)).toBe("Room · You and 1 other · p2party");
    expect(roomTitle(0, 1)).toBe("Room · Only you · 1 connecting · p2party");
    expect(roomTitle(2, 0)).toBe("Room · You and 2 others · p2party");
    for (const title of [roomTitle(0, 0), roomTitle(1, 0), roomTitle(0, 1)])
      expect(title).not.toMatch(/\bpeers?\b/iu);
  });
});

describe("the share dialog explains the link in plain words", () => {
  test("one sentence on what the part after # is for, and no protocol words outside Details", () => {
    expect(INVITE_FRAGMENT).toMatch(/^The part after # is [^.]*\.$/u);
    for (const policy of [
      immediateRoomPolicy("nopin"),
      immediateRoomPolicy("pin"),
    ]) {
      const html = renderToString(<ShareRoomWords roomPolicy={policy} />);
      const [outside, details = ""] = html.split("<details");
      expect(words(outside)).toContain(INVITE_FRAGMENT);
      expect(words(outside)).not.toMatch(
        /capability|request line|ML-KEM|cover|immediate delivery/iu,
      );
      expect(details).toMatch(/<summary[^>]*>Details<\/summary>/u);
      expect(words(details)).toContain("ML-KEM-1024");
    }
  });
});
