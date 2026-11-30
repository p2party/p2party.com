import { expect, test } from "bun:test";
import {
  makeBlindInvite,
  blindInviteLink,
  readBlindInvite,
} from "../src/lib/blindChatInvite";

test("the two-store invitation round trips only in the fragment", () => {
  const invite = makeBlindInvite(
    " https://a.example/",
    "https://b.example:443",
    500,
    new Uint8Array(32).fill(222),
  );
  const link = new URL(blindInviteLink(invite, "https://p2party.com"));
  expect(link.search).toBe("");
  expect(link.pathname).toBe("/session-lab/");
  expect(readBlindInvite(link.hash)).toEqual(invite);
  for (const address of [
    "https://a.example",
    "http://b.example",
    "https://b.example/keys",
    "https://foo@b.example",
    "https://b.example/?token=x",
    "https://b.example/#key",
  ]) {
    expect(() =>
      makeBlindInvite("https://a.example", address, 1000, invite.secret),
    ).toThrow();
  }
  expect(() => readBlindInvite(link.hash + "&w=200")).toThrow();
  expect(() => readBlindInvite(link.hash.replace("w=500", "w=7"))).toThrow();
});
