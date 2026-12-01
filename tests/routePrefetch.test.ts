import { describe, expect, test } from "bun:test";

import {
  connectionAllowsIdleFetch,
  nextRoomRoute,
} from "../src/lib/routePrefetch";

describe("an idle page fetches ahead only on a connection that allows it", () => {
  test.each([
    ["Wi-Fi", { type: "wifi" }, true],
    ["Ethernet", { type: "ethernet" }, true],
    ["no type, 4G-class (desktop Chrome)", { effectiveType: "4g" }, true],
    ["cellular", { type: "cellular", effectiveType: "4g" }, false],
    ["Save-Data on Wi-Fi", { type: "wifi", saveData: true }, false],
    ["Save-Data, no type", { effectiveType: "4g", saveData: true }, false],
    ["no type, 3G-class", { effectiveType: "3g" }, false],
    ["no connection information", undefined, false],
  ] as const)("%s", (_, connection, allowed) => {
    expect(connectionAllowsIdleFetch(connection)).toBe(allowed);
  });

  test("only the room picker warms the conversation on idle", () => {
    expect(nextRoomRoute("/rooms/index.html")).toBe("/r");
    for (const path of [
      "/",
      "/r",
      "/blind-chat/",
      "/protocol/",
      "/roadmap/",
      "/explorer/testnet/",
    ])
      expect(nextRoomRoute(path)).toBeNull();
  });
});
