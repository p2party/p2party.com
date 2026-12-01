import { expect, test } from "bun:test";
import {
  checkGroupInviteTime,
  groupContactText,
  groupInviteLink,
  groupReplyText,
  newPrivateGroupDates,
  privateGroupName,
  readGroupContact,
  readGroupInvite,
  readGroupReply,
  type GroupContact,
  type GroupInvite,
} from "../src/lib/privateGroupInvite";
import { isPrivateGroupInviteFragment } from "../src/lib/privateGroupInviteRoute";
import { readVolunteerInvite } from "../src/lib/volunteerInvite";
import { VOLUNTEER_INTRO_MS } from "../src/lib/volunteerLimits";

const groupId = "01".repeat(16);
const host: GroupContact = {
  name: "Νίκος",
  card: {
    version: 1,
    groupId,
    seat: "host",
    identity: "ab".repeat(32),
    fingerprint: "cd".repeat(32),
  },
};
const guest: GroupContact = {
  name: "Λήδα",
  card: {
    version: 1,
    groupId,
    seat: "guest1",
    identity: "12".repeat(32),
    fingerprint: "34".repeat(32),
  },
};
const sdp = (contact: GroupContact) =>
  "v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=fingerprint:sha-256 " +
  contact.card.fingerprint.match(/../gu)!.join(":").toUpperCase() +
  "\r\n";
const issuedAt = Date.UTC(2026, 11, 1, 13);
const invitation: GroupInvite = {
  ...newPrivateGroupDates(issuedAt),
  host,
  seat: "guest1",
  description: { type: "offer", sdp: sdp(host) },
};
const answer = { type: "answer" as const, sdp: sdp(guest) };

test("a private group uses the neutral homepage, fresh group ID, checked host certificate and one invited seat", () => {
  const url = new URL(groupInviteLink(invitation));
  expect(url.origin + url.pathname + url.search).toBe("https://p2party.com/");
  expect(isPrivateGroupInviteFragment(url.hash)).toBe(true);
  expect(isPrivateGroupInviteFragment("#p2party-volunteer-offer-v1.bad")).toBe(
    false,
  );
  for (const input of [url.href, url.hash, url.hash.slice(1)])
    expect(readGroupInvite(input)).toEqual(invitation);
  for (const alternate of [
    url.href.replace("/#", "/?k=#"),
    url.href.replace("/#", "/rooms/#"),
    url.href.replace(".com", ".example"),
    url.href + "&extra",
  ])
    expect(() => readGroupInvite(alternate)).toThrow();
  expect(() => readVolunteerInvite(url.hash)).toThrow();
  expect(() =>
    groupInviteLink({
      ...invitation,
      description: { type: "offer", sdp: sdp(guest) },
    }),
  ).toThrow();
});

test("independently shared public contacts bind the role and group and support Unicode display labels", () => {
  const code = groupContactText(guest);
  expect(readGroupContact(code, groupId, "guest1")).toEqual(guest);
  expect(() => readGroupContact(code, groupId, "guest2")).toThrow();
  expect(() => readGroupContact(code, "00".repeat(16), "guest1")).toThrow();
  expect(() =>
    readGroupContact(groupInviteLink(invitation), groupId, "guest1"),
  ).toThrow();
  expect(() => readGroupInvite(code)).toThrow();
  expect(privateGroupName("", "guest1")).toBe("Guest 1");
  expect(() => privateGroupName("Test\u202eHost", "guest1")).toThrow();
  expect(() => privateGroupName("x".repeat(33), "guest1")).toThrow();
});

test("a guest answer must present the independently pinned guest certificate for the correct unexpired slot", () => {
  const code = groupReplyText(invitation, guest.card, answer, issuedAt);
  expect(readGroupReply(code, invitation, guest.card, issuedAt)).toEqual(
    answer,
  );
  expect(() =>
    readGroupReply(
      code,
      invitation,
      { ...guest.card, fingerprint: host.card.fingerprint },
      issuedAt,
    ),
  ).toThrow();
  expect(() =>
    readGroupReply(
      code,
      { ...invitation, seat: "guest2" },
      guest.card,
      issuedAt,
    ),
  ).toThrow();
  expect(() =>
    readGroupReply(
      code,
      { ...invitation, issuedAt: issuedAt - 1 },
      guest.card,
      issuedAt,
    ),
  ).toThrow();
  expect(() =>
    readGroupReply(code, invitation, guest.card, invitation.expiresAt),
  ).toThrow();
  expect(() =>
    groupReplyText(invitation, guest.card, answer, issuedAt - 1),
  ).toThrow();
  expect(() =>
    groupReplyText(invitation, host.card, answer, issuedAt),
  ).toThrow();
  expect(() => readGroupInvite(code)).toThrow();
});

test("expired offers remain inspectable and invalid, future or overly long windows cannot start a session", () => {
  expect(readGroupInvite(groupInviteLink(invitation))).toEqual(invitation);
  expect(() => checkGroupInviteTime(invitation, issuedAt)).not.toThrow();
  expect(() =>
    checkGroupInviteTime(invitation, invitation.expiresAt),
  ).toThrow();
  expect(() => checkGroupInviteTime(invitation, issuedAt - 1)).toThrow();
  expect(() =>
    groupInviteLink({
      ...invitation,
      expiresAt: issuedAt + VOLUNTEER_INTRO_MS + 1,
    }),
  ).toThrow();
  expect(() => readGroupInvite("x".repeat(100000))).toThrow();
});
