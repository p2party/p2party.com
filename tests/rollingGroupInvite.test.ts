import { expect, test } from "bun:test";
import {
  isRollingInvite,
  isRetiredRollingInvite,
  readRollingInvite,
  readRollingReply,
  rollingInviteLink,
  rollingReplyText,
} from "../src/lib/rollingGroupInvite";
import { isPrivateGroupInviteFragment } from "../src/lib/privateGroupInviteRoute";
import { readGroupInvite } from "../src/lib/privateGroupInvite";
import type {
  DynamicGroupAnswer,
  DynamicGroupContact,
  DynamicGroupInvite,
} from "../src/lib/dynamicGroupTransport";

const coordinator: DynamicGroupContact = {
  name: "Νίκος",
  identity: "12".repeat(32),
  fingerprint: "34".repeat(32),
};
const guest: DynamicGroupContact = {
  name: "Zoë",
  identity: "56".repeat(32),
  fingerprint: "78".repeat(32),
};
const sdp = (card: DynamicGroupContact) =>
  "v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=fingerprint:sha-256 " +
  card.fingerprint.match(/../gu)!.join(":") +
  "\r\n";
const now = Date.now();
const invite: DynamicGroupInvite = {
  version: 3,
  groupId: "21".repeat(16),
  id: "01".repeat(16),
  anchor: "81".repeat(32),
  head: "9a".repeat(32),
  expiresAt: now + 60000,
  coordinator,
  description: { type: "offer", sdp: sdp(coordinator) },
};
const reply: DynamicGroupAnswer = {
  version: 3,
  groupId: invite.groupId,
  id: invite.id,
  member: guest,
  description: { type: "answer", sdp: sdp(guest) },
};

test("rolling invitations carry the genesis and current head only in the homepage fragment and paste locally", () => {
  const url = new URL(rollingInviteLink(invite));
  expect(url.origin + url.pathname + url.search).toBe("https://p2party.com/");
  expect(isPrivateGroupInviteFragment(url.hash)).toBe(true);
  expect(
    isPrivateGroupInviteFragment("#p2party-private-group-v1.previous"),
  ).toBe(true);
  expect(isPrivateGroupInviteFragment("#unrelated")).toBe(false);
  for (const input of [url.href, url.hash, url.hash.slice(1)]) {
    expect(isRollingInvite(input)).toBe(true);
    expect(readRollingInvite(input)).toEqual(invite);
  }
  for (const wrong of [
    url.href.replace("/#", "/other/#"),
    url.href.replace("/#", "/?metadata=1#"),
    url.href.replace(".com", ".example"),
    url.href + "&bad",
    url.href.replace("-v3.", "-v1."),
    url.href.replace("-v3.", "-v2."),
    "x".repeat(100000),
  ])
    expect(() => readRollingInvite(wrong)).toThrow();
  expect(() => readGroupInvite(url.hash)).toThrow();
});

test("an older invitation stays on the page and cannot initiate a new group connection", () => {
  const oldLink = rollingInviteLink(invite).replace("-v3.", "-v2.");
  expect(isPrivateGroupInviteFragment(new URL(oldLink).hash)).toBe(true);
  expect(isRetiredRollingInvite(oldLink)).toBe(true);
  expect(isRollingInvite(oldLink)).toBe(false);
  expect(() => readRollingInvite(oldLink)).toThrow();
  const answer = rollingReplyText(reply, invite, now);
  expect(() =>
    readRollingReply(answer.replace("-v3.", "-v2."), invite, now),
  ).toThrow();
});

test("the locally inspected coordinator contact must match the certificate and timestamps and IDs must be bounded", () => {
  for (const card of [
    { ...invite, anchor: "" },
    { ...invite, head: "no" },
    { ...invite, id: "123" },
    { ...invite, expiresAt: Infinity },
    { ...invite, description: { type: "offer" as const, sdp: sdp(guest) } },
    { ...invite, coordinator: { ...coordinator, name: "bad\u202ename" } },
  ])
    expect(() => rollingInviteLink(card)).toThrow();
  expect(
    readRollingInvite(rollingInviteLink({ ...invite, expiresAt: 1 })).expiresAt,
  ).toBe(1);
});

test("a reply can admit only the intended member on the same live offer and membership head", () => {
  const text = rollingReplyText(reply, invite, now);
  expect(readRollingReply(text, invite, now)).toEqual(reply);
  for (const wrong of [
    { ...invite, groupId: "00".repeat(16) },
    { ...invite, id: "11".repeat(16) },
    { ...invite, anchor: "99".repeat(32) },
    { ...invite, head: "71".repeat(32) },
  ])
    expect(() => readRollingReply(text, wrong, now)).toThrow();
  expect(() => readRollingReply(text, invite, invite.expiresAt)).toThrow();
  expect(() =>
    readRollingReply(rollingInviteLink(invite), invite, now),
  ).toThrow();
  expect(() => readRollingInvite(text)).toThrow();
  expect(() =>
    rollingReplyText({ ...reply, member: coordinator }, invite, now),
  ).toThrow();
  expect(() =>
    rollingReplyText(
      { ...reply, description: { type: "answer", sdp: sdp(coordinator) } },
      invite,
      now,
    ),
  ).toThrow();
});
