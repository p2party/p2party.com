import { describe, expect, test } from "bun:test";
import {
  nameFromRoomLink,
  isRetiredNamedRoomLink,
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
  test("old name links request a replacement and never fill the join form", () => {
    const hash = "#name=orchard-studio";
    expect(isRetiredNamedRoomLink(hash)).toBe(true);
    expect(nameFromRoomLink(hash)).toBe("");
    expect(
      readCopiedRoomInvitation("https://p2party.com/rooms/" + hash),
    ).toBeUndefined();
  });
  test("extra fields, malformed text and older capability fragments never prefill the PIN", () => {
    for (const hash of [
      "#name-v2=one-two&pin=1234",
      "#name-v2=one%26two",
      "#name-v2=%ab",
      "#name-v2=three-of-them",
      "#name-v2=" + "x".repeat(39) + "-n",
      "#v3.abc",
    ])
      expect(nameFromRoomLink(hash)).toBe("");
  });
  test("a complete copied invite fills both fields locally and keeps the PIN outside the URL", () => {
    const words = "apple blue cloud window";
    const message = namedRoomInvitation({
      name: "café-σπίτι",
      words,
    });
    const link = message.split("\n")[0].slice("Join me at ".length);
    expect(link).toBe(namedRoomLink("café-σπίτι"));
    expect(message.split("\n")).toEqual([
      "Join me at " + link,
      "Room: café σπίτι",
      "PIN: " + words,
    ]);
    expect(readCopiedRoomInvitation(message.replaceAll("\n", "\r\n"))).toEqual({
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
      message.replace(words, "apple blue cloud"),
      message.replace(words, words + " extra"),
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
