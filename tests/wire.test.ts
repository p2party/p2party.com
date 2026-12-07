import { expect, test } from "bun:test";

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

const { p2party } = await import("@p2party/session/identity");
const { PAYLOAD_BYTES_PER_CELL } = await import("../src/protocol/wire");

test("the landing page's cell payload is the SDK's", () => {
  expect(PAYLOAD_BYTES_PER_CELL).toBe(p2party.MAX_CHUNK_SIZE);
});
