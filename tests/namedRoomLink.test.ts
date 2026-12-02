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
    const checkWord = "tide";
    const message = namedRoomInvitation({
      name: "café-σπίτι",
      words,
      checkWord,
    });
    const link = message.split("\n")[0].slice("Join me at ".length);
    expect(link).toBe(namedRoomLink("café-σπίτι"));
    expect(readCopiedRoomInvitation(message.replaceAll("\n", "\r\n"))).toEqual({
      name: "café σπίτι",
      words: words + " " + checkWord,
    });
    expect(
      readCopiedRoomInvitation(message.slice(0, message.lastIndexOf("\n"))),
    ).toEqual({
      name: "café σπίτι",
      words,
    });
    expect(readCopiedRoomInvitation(link)).toEqual({
      name: "café σπίτι",
      words: "",
    });
    for (const other of [
      message.replace("Room: café σπίτι", "Room: different place"),
      message.replace("p2party.com", "example.org"),
      message + "\nextra",
      message.replace("Check word: tide", "Check word: tide tide"),
      message.replace("Check word: tide", "Check word: "),
      message.replace(link, link + "&pin=" + words),
      words,
      link.replace("p2party.com", "example.org"),
      link.replace("p2party.com", "example.org@p2party.com"),
      link.replace("/rooms/", "/another/"),
      link + "&secret=foo",
    ]) {
      expect(readCopiedRoomInvitation(other)).toBeUndefined();
    }
  });
});
