import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import releases from "../src/content/releases.json";
import { withReleaseValues } from "../src/lib/releases";
import { capabilities, STATES } from "../src/lib/status";
import { ROUTES } from "../scripts/siteRoutes.mjs";
import guides from "../src/content/guides.json";
import { GUIDE_PAGES } from "../src/pages/routeTable";

const root = join(import.meta.dir, "..");
const read = (...path: string[]) => readFileSync(join(root, ...path));

describe("the website SDK and the public release", () => {
  const manifest = JSON.parse(read("package.json").toString()) as {
    dependencies: Record<string, string>;
  };
  const installed = JSON.parse(
    read("node_modules", "@p2party", "rooms", "package.json").toString(),
  ) as { version: string; private?: boolean; p2party?: { pilot?: boolean } };

  test("the site uses the published SDK or a locally pinned archive with verified integrity", () => {
    const dependency = manifest.dependencies["@p2party/rooms"];
    const candidate = dependency.endsWith("-candidate.tgz");
    if (candidate || installed.p2party?.pilot) {
      if (!candidate) expect(installed.private).toBe(true);
      const lock = JSON.parse(read("package-lock.json").toString()).packages[
        "node_modules/@p2party/rooms"
      ];
      expect(dependency).toMatch(/^file:vendor\/p2party-rooms-[\w.-]+\.tgz$/u);
      const digest = createHash("sha512")
        .update(read(dependency.slice(5)))
        .digest();
      const suffix = candidate ? "candidate" : "swarm-pilot";
      expect(dependency).toBe(
        `file:vendor/p2party-rooms-${installed.version}-${digest.toString("hex").slice(0, 16)}-${suffix}.tgz`,
      );
      expect(lock.resolved).toBe(dependency);
      expect(lock.version).toBe(installed.version);
      expect(lock.integrity).toBe("sha512-" + digest.toString("base64"));
    } else {
      expect(dependency).toBe(releases.sdk.version);
    }
    if (candidate)
      expect(Bun.semver.order(installed.version, releases.sdk.version)).toBe(1);
    else expect(installed.version).toBe(releases.sdk.version);
  });

  test("its download, CDN and release addresses name that version", () => {
    const { version } = releases.sdk;
    expect(releases.sdk.tarball).toBe(
      `https://github.com/p2party/p2party-js/releases/download/rooms-v${version}/p2party-rooms-${version}.tgz`,
    );
    expect(releases.sdk.release).toBe(
      `https://github.com/p2party/p2party-js/releases/tag/rooms-v${version}`,
    );
    expect(releases.sdk.cdn).toBe(
      `https://cdn.p2party.com/rooms@${version}/rooms.mjs`,
    );
  });

  test("the first compatibility row is the current release", () => {
    const [current] = releases.compatibility;
    expect(current.sdk[1]).toBe(releases.sdk.version);
    expect(current.messageProtocol).toBe(releases.sdk.messageProtocol);
    expect(current.signalingProtocol).toBe(releases.signaling.protocol);
    expect(current.server[1]).toBe(releases.signaling.server);
    // A version that will be tagged, not a pre-release name; whether it is
    // on our hosts yet is `deployed`.
    expect(releases.signaling.server).toMatch(/^[0-9]+\.[0-9]+\.[0-9]+$/u);
    expect(typeof releases.signaling.deployed).toBe("boolean");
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
