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
const { absoluteRoomInviteUrl } = await import("../src/protocol/roomAccess");
const { PUBLIC_ORIGIN, resolveInviteOrigin } =
  await import("../src/lib/resolveInviteOrigin");
const { immediateRoomPolicy } = await import("../src/protocol/v4");

const roomUrl = p2party.normalizeRoomCapability(
  p2party.encodeRoomCapabilityBase64Url(
    crypto.getRandomValues(new Uint8Array(32)),
  ),
);

/** Run `body` as if the page were served from `origin`. */
const servedFrom = <T>(origin: string, body: () => T): T => {
  const had = "window" in globalThis;
  const previous = (globalThis as { window?: unknown }).window;
  Object.defineProperty(globalThis, "window", {
    value: { location: { origin, href: `${origin}/r/` } },
    configurable: true,
    writable: true,
  });
  try {
    return body();
  } finally {
    if (had)
      Object.defineProperty(globalThis, "window", {
        value: previous,
        configurable: true,
        writable: true,
      });
    else delete (globalThis as { window?: unknown }).window;
  }
};

describe("invitation links always point at the real site", () => {
  test("whatever origin the page itself is served from", () => {
    for (const origin of [
      "https://localhost", // the Android app
      "capacitor://localhost", // the iOS app
      "http://p2party.com", // plain HTTP
      "http://127.0.0.1:5173", // a development server
    ]) {
      const link = servedFrom(origin, () =>
        absoluteRoomInviteUrl(roomUrl, immediateRoomPolicy("nopin")),
      );
      expect({ origin, link: new URL(link).origin }).toEqual({
        origin,
        link: PUBLIC_ORIGIN,
      });
      expect(link).toStartWith("https://p2party.com/r#v5.");
    }
  });

  test("only the build-time variable changes it, and only to an origin", () => {
    expect(PUBLIC_ORIGIN).toBe("https://p2party.com");
    expect(resolveInviteOrigin(undefined)).toBe(PUBLIC_ORIGIN);
    expect(resolveInviteOrigin("")).toBe(PUBLIC_ORIGIN);
    expect(resolveInviteOrigin("http://127.0.0.1:5840")).toBe(
      "http://127.0.0.1:5840",
    );
    expect(resolveInviteOrigin("http://127.0.0.1:5840/some/path?x#y")).toBe(
      "http://127.0.0.1:5840",
    );
    expect(() => resolveInviteOrigin("javascript:alert(1)")).toThrow();
    expect(() => resolveInviteOrigin("not a url")).toThrow();
  });
});
