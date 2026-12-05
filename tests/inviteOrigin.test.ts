import { describe, expect, test } from "bun:test";

import {
  PUBLIC_ORIGIN,
  resolveInviteOrigin,
} from "../src/lib/resolveInviteOrigin";

describe("invitation links always point at the real site", () => {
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
