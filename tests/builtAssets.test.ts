import { afterAll, describe, expect, test } from "bun:test";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { builtSite } from "./support/site";

/**
 * What the built site makes a browser download, read from the output the
 * bucket would receive. Byte limits are named here so a change that grows a
 * download past them has to change the limit, in review.
 */
const site = builtSite();
afterAll(() => site.remove());

const file = (path: string) => join(site.dist, path.replace(/^\//u, ""));

/** Width and height from a PNG's IHDR chunk. */
const pngSize = (bytes: Buffer) => {
  expect(bytes.subarray(0, 8)).toEqual(
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  );
  expect(bytes.subarray(12, 16).toString("latin1")).toBe("IHDR");
  return `${bytes.readUInt32BE(16).toString()}x${bytes.readUInt32BE(20).toString()}`;
};

describe("the web manifest's icons", () => {
  // Chrome downloads one manifest icon on every first visit to judge whether
  // the site can be installed, so the icons are as small as their sizes allow.
  // The pair Chrome and Android ask for; Chrome wants at least 144 px.
  const ICON_LIMIT_BYTES: Record<string, number> = {
    "192x192": 40_000,
    "512x512": 130_000,
  };
  const manifest = JSON.parse(
    readFileSync(file("manifest.webmanifest"), "utf8"),
  ) as {
    icons: { src: string; type: string; sizes: string; purpose?: string }[];
  };

  test("are a 192 and a 512 px PNG, each under its limit", () => {
    expect(manifest.icons.map((icon) => icon.sizes).sort()).toEqual(
      Object.keys(ICON_LIMIT_BYTES).sort(),
    );
    for (const icon of manifest.icons) {
      const bytes = readFileSync(file(icon.src));
      expect({ src: icon.src, type: icon.type, size: pngSize(bytes) }).toEqual({
        src: icon.src,
        type: "image/png",
        size: icon.sizes,
      });
      expect(statSync(file(icon.src)).size).toBeLessThan(
        ICON_LIMIT_BYTES[icon.sizes],
      );
    }
  });

  test("none is offered as maskable, as the artwork has no safe zone", () => {
    for (const icon of manifest.icons)
      expect(icon.purpose ?? "any").toBe("any");
  });
});
