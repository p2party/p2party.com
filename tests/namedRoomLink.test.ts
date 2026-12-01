import { describe, expect, test } from "bun:test";
import {
  nameFromRoomLink,
  namedRoomLink,
  namedRoomInvitation,
  readCopiedRoomInvitation,
} from "../src/lib/namedRoomLink";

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
  test("a complete copied invite fills both fields locally and keeps the PIN outside the URL", () => {
    const words = "apple blue cloud window";
    const message = namedRoomInvitation("café-σπίτι", words);
    const link = message.split("\n")[0].slice("Join me at ".length);
    expect(link).toBe(namedRoomLink("café-σπίτι"));
    expect(readCopiedRoomInvitation(message.replaceAll("\n", "\r\n"))).toEqual({
      name: "café σπίτι",
      words,
    });
    for (const other of [
      message.replace("Room: café σπίτι", "Room: different place"),
      message.replace("p2party.com", "example.org"),
      message + "\nextra",
      words,
      link,
    ]) {
      expect(readCopiedRoomInvitation(other)).toBeUndefined();
    }
  });
});
