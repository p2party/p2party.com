import { describe, expect, test } from "bun:test";
import { nameFromRoomLink, namedRoomLink } from "../src/lib/namedRoomLink";

describe("name-only room links", () => {
  test("a link or QR carries only the shared name across devices", () => {
    const link = new URL(namedRoomLink("café-σπίτι"));
    expect(link.origin).toBe("https://p2party.com");
    expect(link.pathname).toBe("/rooms/");
    expect(link.search).toBe("");
    expect(nameFromRoomLink(link.hash)).toBe("café σπίτι");
  });
  test("extra fields, malformed text and older capability fragments never prefill the PIN", () => {
    for (const hash of [
      "#name=one-two&pin=1234",
      "#name=one%26two",
      "#name=%ab",
      "#name=three-of-them",
      "#name=" + "x".repeat(39) + "-n",
      "#v1.abc",
    ])
      expect(nameFromRoomLink(hash)).toBe("");
  });
});
