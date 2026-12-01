import { expect, test } from "bun:test";
import {
  groupEntryLink,
  protectGroupEntry,
  introductionContact,
  introductionCommitment,
  readIntroductionContact,
  signGuestReply,
  verifyGuestReply,
  newGroupEntry,
  readGroupEntry,
} from "../src/lib/groupIntroduction";
import { checkoutKey } from "../src/lib/hostedBlindChat";
import { encodePrivateFields } from "../src/lib/privateInviteFields";
import { BLIND_GROUP_INVITE_PREFIX } from "../src/lib/privateGroupInviteRoute";

test("a sponsored, reserved or custom introduction pins the same group and coordinator", () => {
  const group = newGroupEntry("a".repeat(32), "c".repeat(64), false);
  const guest = checkoutKey();
  const services = [
    undefined,
    { kind: "reserved" as const, guest },
    {
      kind: "custom" as const,
      origins: ["https://alpha.example", "https://beta.example"] as [
        string,
        string,
      ],
      windowMs: 500,
    },
  ];
  for (const service of services) {
    const entry = { ...group, service };
    const url = new URL(groupEntryLink(entry));
    expect(url.origin).toBe("https://p2party.com");
    expect(url.search).toBe("");
    expect(readGroupEntry(url.hash)).toMatchObject(group);
    expect(readGroupEntry(url.hash).service).toEqual(service);
  }
  const fields = [
    group.groupId,
    group.coordinator,
    group.key,
    group.secret,
    group.expires,
    false,
  ];
  const parse = (service: unknown) =>
    readGroupEntry(
      encodePrivateFields(BLIND_GROUP_INVITE_PREFIX, [...fields, service]),
    );
  expect(() =>
    parse(["custom", "http://alpha.example", "https://beta.example", 500]),
  ).toThrow();
  expect(() => parse(["reserved", guest, checkoutKey()])).toThrow();
  expect(() =>
    parse(["custom", "https://alpha.example", "https://alpha.example", 500]),
  ).toThrow();
});

test("a successor can listen with a certified contact, while only the invitation holder can sign the fresh reply", async () => {
  const room = newGroupEntry("a".repeat(32), "c".repeat(64), true);
  const anchor = "b".repeat(64),
    parent = "d".repeat(64),
    hostSeat = checkoutKey();
  room.service = { kind: "reserved", guest: checkoutKey() };
  const entry = await protectGroupEntry(room, anchor, parent, hostSeat);
  const guest = readGroupEntry(new URL(groupEntryLink(entry)).hash);
  expect(guest).toEqual(entry);
  const backup = introductionContact(entry, hostSeat);
  const ticket = await introductionCommitment(backup);
  const restored = await readIntroductionContact(
    backup,
    room.groupId,
    anchor,
    ticket,
    parent,
  );
  expect(restored.entry.authority?.seed).toBeUndefined();
  expect(() => readGroupEntry(new URL(backup.link).hash)).toThrow();
  expect(groupEntryLink(guest)).not.toContain(hostSeat);
  await expect(
    readIntroductionContact(
      { ...backup, hostSeat: checkoutKey() },
      room.groupId,
      anchor,
      ticket,
      parent,
    ),
  ).rejects.toThrow();
  await expect(
    readIntroductionContact(
      backup,
      room.groupId,
      anchor,
      ticket,
      "f".repeat(64),
    ),
  ).rejects.toThrow();
  await expect(
    signGuestReply(restored.entry, ticket, "reply"),
  ).rejects.toThrow();
  const proof = await signGuestReply(
    guest,
    ticket,
    "fresh offer and guest fingerprint",
  );
  expect(await verifyGuestReply(restored.entry, ticket, proof)).toBe(
    "fresh offer and guest fingerprint",
  );
  await expect(
    verifyGuestReply(restored.entry, ticket, proof + "changed"),
  ).rejects.toThrow();
  await expect(
    verifyGuestReply(restored.entry, anchor, proof),
  ).rejects.toThrow();
  const tampered = { ...restored.entry, key: checkoutKey() };
  await expect(
    readIntroductionContact(
      introductionContact(tampered, hostSeat),
      room.groupId,
      anchor,
      ticket,
      parent,
    ),
  ).rejects.toThrow();
});

test("a new host can share the identical permanent group link", async () => {
  const base = newGroupEntry("a".repeat(32), "c".repeat(64), true),
    anchor = "b".repeat(64),
    parent = "d".repeat(64);
  const link = await protectGroupEntry(base, anchor, parent, undefined, true);
  const backup = introductionContact(link);
  const ticket = await introductionCommitment(backup);
  const saved = await readIntroductionContact(
    backup,
    base.groupId,
    anchor,
    ticket,
    parent,
  );
  expect(saved.entry.expires).toBe(0);
  expect(groupEntryLink(saved.entry)).toBe(groupEntryLink(link));
  const signature = await signGuestReply(link, ticket, "Guest two");
  expect(await verifyGuestReply(saved.entry, ticket, signature)).toBe(
    "Guest two",
  );
});
