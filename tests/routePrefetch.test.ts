import { describe, expect, test } from "bun:test";

import {
  connectionAllowsIdleFetch,
  LIKELY_NEXT,
} from "../src/lib/routePrefetch";
import { pagesForPath } from "../src/pages/registry";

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

  test("the likeliest next routes are pages the site has", () => {
    expect(LIKELY_NEXT.length).toBeGreaterThanOrEqual(2);
    expect(LIKELY_NEXT.length).toBeLessThanOrEqual(3);
    for (const route of LIKELY_NEXT)
      expect(pagesForPath(route)).not.toEqual(["NotFound"]);
  });
});
