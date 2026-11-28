import { describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import releases from "../src/content/releases.json";
import { withReleaseValues } from "../src/lib/releases";
import { capabilities, STATES } from "../src/lib/status";
import { ROUTES } from "../scripts/siteRoutes.mjs";
import sdkSizes from "../src/content/sdk-sizes.json";
import guides from "../src/content/guides.json";
import { GUIDE_PAGES } from "../src/pages/registry";

const root = join(import.meta.dir, "..");
const read = (...path: string[]) => readFileSync(join(root, ...path));

describe("releases.json names the SDK this site is built with", () => {
  const manifest = JSON.parse(read("package.json").toString()) as {
    dependencies: Record<string, string>;
  };
  const installed = JSON.parse(
    read("node_modules", "p2party", "package.json").toString(),
  ) as { version: string };

  test("its version is the one package.json depends on", () => {
    const dependency = /^file:vendor\/p2party-(.+)\.tgz$/u.exec(
      manifest.dependencies.p2party,
    );
    expect(dependency?.[1]).toBe(releases.sdk.version);
    expect(installed.version).toBe(releases.sdk.version);
  });

  test("its download, CDN and release addresses name that version", () => {
    const { version } = releases.sdk;
    expect(releases.sdk.tarball).toBe(
      `https://github.com/p2party/p2party-js/releases/download/v${version}/p2party-${version}.tgz`,
    );
    expect(releases.sdk.release).toBe(
      `https://github.com/p2party/p2party-js/releases/tag/v${version}`,
    );
    expect(releases.sdk.cdn).toBe(
      `https://cdn.p2party.com/@${version}/p2party.min.js`,
    );
  });

  test("its integrity value is the vendored browser bundle's SHA-384", () => {
    const bundle = read("node_modules", "p2party", "lib", "index.min.js");
    expect(releases.sdk.integrity).toBe(
      `sha384-${createHash("sha384").update(bundle).digest("base64")}`,
    );
  });

  test("the first compatibility row is the current release", () => {
    const [current] = releases.compatibility;
    expect(current.sdk[1]).toBe(releases.sdk.version);
    expect(current.messageProtocol).toBe(releases.sdk.messageProtocol);
    expect(current.signalingProtocol).toBe(releases.signaling.protocol);
    expect(current.server[1]).toBe(releases.signaling.server);
  });

  test("guides take versions from it and fail on an unknown name", () => {
    expect(
      withReleaseValues("SDK **{{sdk.version}}**, v{{ signaling.protocol }}"),
    ).toBe(
      `SDK **${releases.sdk.version}**, v${String(releases.signaling.protocol)}`,
    );
    expect(() => withReleaseValues("{{sdk.colour}}")).toThrow(
      "Unknown release value {{sdk.colour}}",
    );
  });
});

describe("status.json is one list of capabilities with a state", () => {
  test("every entry has a known state, a unique id and one plain line", () => {
    expect(new Set(capabilities.map(({ id }) => id)).size).toBe(
      capabilities.length,
    );
    for (const item of capabilities) {
      expect({ id: item.id, state: STATES.includes(item.state) }).toEqual({
        id: item.id,
        state: true,
      });
      expect(["rooms", "ledger", "project"]).toContain(item.topic);
      expect(item.title.length).toBeGreaterThan(3);
      expect(item.description).not.toContain("\n");
      expect(item.description.length).toBeLessThanOrEqual(160);
      expect(item.evidenceLabel.length).toBeGreaterThan(3);
    }
  });

  test("each state has entries", () => {
    for (const state of STATES)
      expect(capabilities.some((item) => item.state === state)).toBe(true);
  });

  test("evidence is a published page or an https address", () => {
    const routes = new Set<string>(ROUTES);
    for (const { id, evidence } of capabilities) {
      const url = new URL(evidence, "https://p2party.com");
      if (url.origin === "https://p2party.com") {
        // The slashed address the host serves directly.
        expect({ id, path: url.pathname.endsWith("/") }).toEqual({
          id,
          path: true,
        });
        expect({
          id,
          route: routes.has(url.pathname.replace(/\/$/u, "")),
        }).toEqual({ id, route: true });
      } else
        expect({ id, protocol: url.protocol }).toEqual({
          id,
          protocol: "https:",
        });
    }
  });
});

describe("the guide list agrees with guides.json", () => {
  // guides.json drives the prerender, sitemap and descriptions; GUIDE_PAGES
  // drives the route table. "wallet" is the separate wallet document.
  test("both name the same guides", () => {
    expect([...GUIDE_PAGES].sort()).toEqual(
      Object.keys(guides)
        .filter((page) => page !== "wallet")
        .sort(),
    );
  });
});

describe("the SDK sizes on /developers/ are measured", () => {
  // Run under node, as the build is: gzip output differs between zlib builds,
  // so the compressed sizes are those Node's zlib produces.
  test("sdk-sizes.json is what scripts/sdkSizes.mjs measures now", () => {
    const check = spawnSync("node", ["scripts/sdkSizes.mjs", "--check"], {
      cwd: root,
      encoding: "utf8",
    });
    expect({ status: check.status, stderr: check.stderr }).toEqual({
      status: 0,
      stderr: "",
    });
    expect(sdkSizes.version).toBe(releases.sdk.version);
  });
});
