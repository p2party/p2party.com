import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

import { canHydrate } from "../src/lib/prerenderedRoute";
import { directoryAddress, pagesForPath } from "../src/pages/routeTable";

/**
 * The host answers an unknown address with 404 and the landing page's bytes.
 * Before any module script runs, public/route-guard.js compares the route the
 * markup was rendered for with the address, and hides the stale content area
 * until the app has rendered the right view; main.tsx then decides between
 * hydrating and rendering fresh by the same comparison.
 */
const guard = readFileSync(
  new URL("../public/route-guard.js", import.meta.url),
  "utf8",
);

/** Run the guard as a browser would, against a page and an address. */
const pending = (route: string | null, pathname: string) => {
  const attributes = new Map<string, string>();
  runInNewContext(guard, {
    location: { pathname },
    document: {
      querySelector: (selector: string) =>
        selector === 'meta[name="p2party-route"]' && route !== null
          ? {
              getAttribute: (name: string) =>
                name === "content" ? route : null,
            }
          : null,
      documentElement: {
        setAttribute: (name: string, value: string) =>
          attributes.set(name, value),
      },
    },
  });
  return attributes.has("data-route-pending");
};

describe("the route guard", () => {
  test("hides the landing page served for an unknown address", () => {
    expect(pending("/", "/this-does-not-exist-xyz")).toBe(true);
    expect(pending("/", "/blog/nonexistent-post/")).toBe(true);
  });

  test("leaves a page alone at its own address, slashed or not", () => {
    expect(pending("/", "/")).toBe(false);
    expect(pending("/protocol", "/protocol/")).toBe(false);
    expect(pending("/protocol", "/protocol")).toBe(false);
    expect(pending("/blog/the-64-kib-lie", "/blog/the-64-kib-lie/")).toBe(
      false,
    );
  });

  test("never hides a page that was not prerendered or is the 404 page", () => {
    // The development server and the native apps serve the unrendered shell.
    expect(pending(null, "/anything")).toBe(false);
    expect(pending("", "/anything")).toBe(false);
    // 404.html is already the not-found view, for any address.
    expect(pending("*", "/this-does-not-exist-xyz")).toBe(false);
  });
});

describe("hydrating or rendering fresh", () => {
  test("hydrates a page at the address it was rendered for", () => {
    expect(canHydrate("/", "/")).toBe(true);
    expect(canHydrate("/protocol", "/protocol/")).toBe(true);
    expect(canHydrate("/r", "/r/")).toBe(true);
  });

  test("renders fresh when the markup belongs to another address", () => {
    expect(canHydrate("/", "/this-does-not-exist-xyz")).toBe(false);
    expect(canHydrate("/", "/blog/nonexistent-post/")).toBe(false);
    expect(canHydrate(undefined, "/")).toBe(false);
    expect(canHydrate("", "/")).toBe(false);
  });

  test("hydrates 404.html only where the generic not-found view applies", () => {
    expect(canHydrate("*", "/this-does-not-exist-xyz")).toBe(true);
    // An unknown field note has its own not-found view.
    expect(canHydrate("*", "/blog/nonexistent-post/")).toBe(false);
  });
});

describe("a directory's index.html is the directory's page", () => {
  // The bucket serves dist/protocol/index.html at /protocol/ and also at
  // /protocol/index.html. Both addresses name the protocol page.
  test("the route guard leaves the page alone", () => {
    expect(pending("/", "/index.html")).toBe(false);
    expect(pending("/protocol", "/protocol/index.html")).toBe(false);
    expect(pending("/explorer/testnet", "/explorer/testnet/index.html")).toBe(
      false,
    );
    expect(pending("/protocol", "/roadmap/index.html")).toBe(true);
  });

  test("the app hydrates it and resolves the page's own module", () => {
    expect(canHydrate("/", "/index.html")).toBe(true);
    expect(canHydrate("/protocol", "/protocol/index.html")).toBe(true);
    expect(canHydrate("*", "/protocol/index.html")).toBe(false);
    expect(pagesForPath("/index.html")).toEqual(["Home"]);
    expect(pagesForPath("/protocol/index.html")).toEqual(["Guide"]);
    expect(pagesForPath("/blog/index.html")).toEqual(["Blog"]);
  });

  test("the router is shown the directory address", () => {
    expect(directoryAddress("/index.html")).toBe("/");
    expect(directoryAddress("/protocol/index.html")).toBe("/protocol/");
    expect(directoryAddress("/protocol/")).toBe("/protocol/");
    expect(directoryAddress("/r/")).toBe("/r/");
    // Only a final index.html names a directory.
    expect(directoryAddress("/index.html/x")).toBe("/index.html/x");
    expect(directoryAddress("/blog/my-index.html")).toBe("/blog/my-index.html");
  });
});
