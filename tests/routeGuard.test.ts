import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

import { canHydrate } from "../src/lib/prerenderedRoute";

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
