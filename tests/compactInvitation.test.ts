import { expect, test } from "bun:test";
import { BASE64URL } from "@p2party/protocol";
import {
  BLIND_GROUP_INVITE_PREFIX,
  MAX_BLIND_GROUP_CODE,
  groupEntryLink,
  newGroupEntry,
  protectGroupEntry,
  type GroupEntry,
} from "@p2party/rooms";
import QRCode from "qrcode";

import { readRoomInvitation } from "../src/lib/roomInvitation";
import {
  pastedInviteFragment,
  protocolRoomFragment,
  roomLink,
} from "../src/lib/roomRoutes";
import { resolveUniversalLinkTarget } from "../src/protocol/universalLink";

const random = (length: number) =>
  crypto.getRandomValues(new Uint8Array(length));
const digest = () => random(64).toHex();
const freshRoom = () => {
  const anchor = digest();
  return protectGroupEntry(
    newGroupEntry(random(16).toHex(), random(32).toHex(), true),
    anchor,
    anchor,
    undefined,
    true,
  );
};

test("the first compact format stays readable across releases", () => {
  const entry: GroupEntry = {
    groupId: "00".repeat(16),
    coordinator: "11".repeat(32),
    key: new Uint8Array(32).fill(0x22).toBase64(BASE64URL),
    secret: new Uint8Array(32).fill(0x33).toBase64(BASE64URL),
    expires: 1,
    recovery: false,
  };
  const fragment =
    "#invite=1.W4AAAAAAAAAAAAAAAAAAAAAALIERERERERERERERERERERERERERERERERERERERERERESyEIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIshDMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzMzLDEsZmFsc2Vd";
  expect(readRoomInvitation(fragment, false)).toEqual({ kind: "link", entry });
  expect(new URL(roomLink(groupEntryLink(entry))).hash).toBe(fragment);
});

test("a fresh reusable invitation fits half the old text and a version 15 QR", async () => {
  const entry = await freshRoom();
  const link = groupEntryLink(entry);
  const old = link.replace("/#" + BLIND_GROUP_INVITE_PREFIX, "/r/#invite=");
  const shared = roomLink(link);
  const url = new URL(shared);
  expect(url.pathname + url.search).toBe("/r/");
  expect(url.hash.startsWith("#invite=1.")).toBe(true);
  expect(shared.length).toBeLessThan(old.length / 2);
  expect(
    QRCode.create(shared, { errorCorrectionLevel: "M" }).version,
  ).toBeLessThanOrEqual(15);
  expect(protocolRoomFragment(url.hash)).toBe(new URL(link).hash);
  expect(readRoomInvitation(shared, false)).toEqual({ kind: "link", entry });
  expect(readRoomInvitation(old, false)).toEqual({ kind: "link", entry });
  expect(resolveUniversalLinkTarget(old)).toBe(url.pathname + url.hash);
  expect(resolveUniversalLinkTarget(shared)).toBe(url.pathname + url.hash);
  expect(() => readRoomInvitation(shared, true)).toThrow(
    "Room links open on p2party.com.",
  );
});

test("rotated links preserve distinct digests, signed lookup, operator names and identity widths", async () => {
  const base = await freshRoom();
  const operator = (id: string, name: string) => ({
    name,
    origin: "https://" + id + ".example",
    store: "https://store." + id + ".example",
    key: "ed25519." + random(32).toBase64(BASE64URL),
  });
  const entry: GroupEntry = {
    ...base,
    coordinator: "02" + digest(),
    service: {
      kind: "operators",
      operators: [operator("a", "Αθήνα"), operator("b", "b".repeat(43))],
    },
    authority: {
      ...base.authority,
      parent: digest(),
      verifier: "02" + digest(),
      seed: random(72).toBase64(BASE64URL),
      lookup: { policy: { mode: "never" }, signature: digest() },
    },
  };
  const sdk = groupEntryLink(entry);
  const shared = roomLink(sdk);
  expect(shared).toContain("#invite=1.");
  expect(pastedInviteFragment(shared)).toBe(new URL(sdk).hash);
  expect(readRoomInvitation(shared, false)).toEqual({ kind: "link", entry });
});

test("bad compact codes are rejected without accepting a partial or oversized field", () => {
  for (const payload of [
    "",
    "bad=",
    "a".repeat(MAX_BLIND_GROUP_CODE),
    Uint8Array.of(0xff).toBase64(BASE64URL),
    Uint8Array.of(0x80, 1, 2).toBase64(BASE64URL),
    Uint8Array.of(0x87).toBase64(BASE64URL),
    Uint8Array.of(
      0x82,
      ...new Uint8Array(64),
      ...new Uint8Array(300).fill(0x87),
    ).toBase64(BASE64URL),
  ]) {
    const link = "https://p2party.com/r/#invite=1." + payload;
    expect(pastedInviteFragment(link)).toBeUndefined();
    expect(resolveUniversalLinkTarget(link)).toBeUndefined();
    expect(() => readRoomInvitation(link, false)).toThrow();
  }
});
