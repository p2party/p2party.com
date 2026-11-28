import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

/**
 * public/https-upgrade.js runs first in every page's <head>. A visit to
 * http://p2party.com/… is moved to the same address over HTTPS until the CDN
 * redirects plain HTTP itself; everything else is left alone.
 */
const script = readFileSync(
  new URL("../public/https-upgrade.js", import.meta.url),
  "utf8",
);

/** Where the script sends a browser that is at `address`, if anywhere. */
const destination = (address: string) => {
  const url = new URL(address);
  const replaced: string[] = [];
  runInNewContext(script, {
    location: {
      protocol: url.protocol,
      hostname: url.hostname,
      host: url.host,
      pathname: url.pathname,
      search: url.search,
      hash: url.hash,
      href: url.href,
      replace: (target: string) => replaced.push(target),
      assign: () => {
        throw new Error("assign would add a history entry");
      },
    },
  });
  expect(replaced.length).toBeLessThanOrEqual(1);
  return replaced[0];
};

describe("the HTTPS upgrade", () => {
  test("moves plain HTTP on p2party.com to HTTPS, keeping the address", () => {
    expect(destination("http://p2party.com/")).toBe("https://p2party.com/");
    expect(destination("http://p2party.com/protocol/?x=1#walkthrough")).toBe(
      "https://p2party.com/protocol/?x=1#walkthrough",
    );
  });

  test("keeps a room invitation in the fragment", () => {
    const invitation = "#v1.Zk3m_0aQ-4f1Gx9bTzH2mY6cW8rE5uLpNqVsAiKjD7o";
    expect(destination(`http://p2party.com/r/${invitation}`)).toBe(
      `https://p2party.com/r/${invitation}`,
    );
  });

  test("moves www over plain HTTP to the apex over HTTPS", () => {
    expect(destination("http://www.p2party.com/blog/?a=b#c")).toBe(
      "https://p2party.com/blog/?a=b#c",
    );
  });

  test("does nothing over HTTPS", () => {
    expect(destination("https://p2party.com/r/#v1.abc")).toBeUndefined();
    expect(destination("https://www.p2party.com/")).toBeUndefined();
  });

  test("does nothing on a development or local address", () => {
    expect(destination("http://localhost:5173/")).toBeUndefined();
    expect(destination("http://127.0.0.1:4173/protocol/")).toBeUndefined();
    expect(destination("http://192.168.1.20:3000/")).toBeUndefined();
    expect(destination("http://[::1]:4173/")).toBeUndefined();
  });

  test("does nothing inside the native apps", () => {
    expect(destination("capacitor://localhost/")).toBeUndefined();
    expect(destination("https://localhost/r/#v1.abc")).toBeUndefined();
    expect(destination("ionic://localhost/")).toBeUndefined();
  });

  test("does nothing on another host", () => {
    expect(destination("http://p2party.com.example/")).toBeUndefined();
    expect(destination("http://example.com/")).toBeUndefined();
  });
});
