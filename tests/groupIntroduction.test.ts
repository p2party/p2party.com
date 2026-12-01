import { expect, test } from "bun:test";
import {
  groupEntryLink,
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
