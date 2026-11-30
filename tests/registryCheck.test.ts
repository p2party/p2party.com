import { describe, expect, test } from "bun:test";

import releases from "../src/content/releases.json";
import { compareVersions, registryVerdict } from "../src/lib/registryCheck";

describe("what the hosted service makes of a registry version", () => {
  test("the current release", () => {
    expect(registryVerdict(releases.sdk.version)).toEqual({ kind: "current" });
  });

  test("an older release that speaks the same signaling protocol", () => {
    expect(registryVerdict("0.15.0")).toEqual({
      kind: "older-accepted",
      signalingProtocol: releases.signaling.protocol,
    });
    // A 0.15.0 release candidate already spoke signaling protocol 5.
    expect(registryVerdict("0.15.0-rc.1").kind).toBe("older-accepted");
  });

  test("the 0.14 line speaks signaling protocol 4 and is refused", () => {
    expect(registryVerdict("0.14.10")).toEqual({
      kind: "refused",
      signalingProtocol: 4,
    });
  });

  test("anything older than the first protocol-5 release is refused", () => {
    expect(registryVerdict("0.9.2")).toEqual({
      kind: "refused",
      signalingProtocol: null,
    });
  });

  test("a newer release is not judged by this site's table", () => {
    const [major, minor] = releases.sdk.version.split(".").map(Number);
    expect(registryVerdict([major, minor! + 1, 0].join("."))).toEqual({
      kind: "newer",
    });
    expect(registryVerdict([major! + 1, 0, 0].join("."))).toEqual({
      kind: "newer",
    });
  });

  test("versions compare by number, not by text", () => {
    expect(compareVersions("0.15.10", "0.15.2")).toBe(1);
    expect(compareVersions("0.15.0-rc.0", "0.15.0")).toBe(-1);
    expect(compareVersions("0.14.10", "0.14.10")).toBe(0);
    expect(() => registryVerdict("latest")).toThrow();
  });
});
