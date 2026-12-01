import { PUBLIC_ORIGIN } from "./resolveInviteOrigin";
import {
  decodePrivateFields,
  encodePrivateFields,
} from "./privateInviteFields";
import { PRIVATE_GROUP_INVITE_PREFIX } from "./privateGroupInviteRoute";
import { validatePrivateGroupContact } from "./privateGroupRoster";
import { fingerprint } from "./volunteerChannels";
import { VOLUNTEER_INTRO_MS, VOLUNTEER_MAX_SDP } from "./volunteerLimits";
import type {
  PrivateGroupContact,
  PrivateGroupDescription,
  PrivateGroupGuestSeat,
  PrivateGroupSeat,
} from "./privateGroupTransport";

export type GroupContact = { card: PrivateGroupContact; name: string };
export type GroupInvite = {
  host: GroupContact;
  seat: PrivateGroupGuestSeat;
  issuedAt: number;
  expiresAt: number;
  description: PrivateGroupDescription;
};
export const guestSeats: readonly PrivateGroupGuestSeat[] = [
  "guest1",
  "guest2",
];
export const seatLabel = (seat: PrivateGroupSeat) =>
  ({ host: "Host", guest1: "Guest 1", guest2: "Guest 2" })[seat];
export const otherGuest = (
  seat: PrivateGroupGuestSeat,
): PrivateGroupGuestSeat => (seat === "guest1" ? "guest2" : "guest1");
const contactPrefix = "p2party-private-group-contact-v1.";
const replyPrefix = "p2party-private-group-reply-v1.";
const linkPrefix = PUBLIC_ORIGIN + "/#";
const maxCode = 4 * Math.ceil((2 * VOLUNTEER_MAX_SDP + 1024) / 3);

export function newPrivateGroupDates(issuedAt = Date.now()) {
  return { issuedAt, expiresAt: issuedAt + VOLUNTEER_INTRO_MS };
}

export function privateGroupName(
  input: string,
  seat: PrivateGroupSeat,
): string {
  if (input.length > 128)
    throw Error("Use a display name of up to 32 characters.");
  const name = input.trim().normalize("NFC") || seatLabel(seat);
  if ([...name].length > 32 || /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(name))
    throw Error("Use a display name of up to 32 visible characters.");
  return name;
}

function packedContact({ card, name }: GroupContact) {
  validatePrivateGroupContact(card, card.groupId, card.seat);
  return [
    card.groupId,
    card.seat,
    card.identity,
    card.fingerprint,
    encodeURIComponent(privateGroupName(name, card.seat)),
  ];
}
function unpackedContact(
  fields: unknown[],
  groupId: string,
  seat: PrivateGroupSeat,
): GroupContact {
  const [id, role, identity, pin, name] = fields;
  if (fields.length !== 5 || typeof name !== "string" || name.length > 384)
    throw Error("This contact code is incomplete.");
  const card = validatePrivateGroupContact(
    { version: 1, groupId: id, seat: role, identity, fingerprint: pin },
    groupId,
    seat,
  );
  return { card, name: privateGroupName(decodeURIComponent(name), seat) };
}
export const groupContactText = (contact: GroupContact) =>
  encodePrivateFields(contactPrefix, packedContact(contact));
export function readGroupContact(
  code: string,
  groupId: string,
  seat: PrivateGroupSeat,
): GroupContact {
  if (code.length > 1024) throw Error("This contact code is too long.");
  return unpackedContact(
    decodePrivateFields(code.trim(), contactPrefix, 960),
    groupId,
    seat,
  );
}
function checkSdp(
  description: PrivateGroupDescription,
  expectedType: "offer" | "answer",
  contact: PrivateGroupContact,
) {
  if (
    fingerprint(description, expectedType) !== contact.fingerprint ||
    !/^[\t\n\r\x20-\x7e]+$/u.test(description.sdp)
  )
    throw Error(
      "The connection description does not match the independently shared contact.",
    );
}
function checkDates(issuedAt: number, expiresAt: number) {
  if (
    !Number.isSafeInteger(issuedAt) ||
    !Number.isSafeInteger(expiresAt) ||
    issuedAt <= 0 ||
    expiresAt > 8_640_000_000_000_000 ||
    expiresAt <= issuedAt ||
    expiresAt - issuedAt > VOLUNTEER_INTRO_MS
  )
    throw Error("This invitation has invalid dates.");
}
export function checkGroupInviteTime(
  invite: Pick<GroupInvite, "issuedAt" | "expiresAt">,
  now = Date.now(),
) {
  if (now < invite.issuedAt || now >= invite.expiresAt)
    throw Error("This invitation is outside its time window.");
}
function checkOffer(invite: GroupInvite): GroupInvite {
  checkDates(invite.issuedAt, invite.expiresAt);
  if (invite.host.card.seat !== "host" || !guestSeats.includes(invite.seat))
    throw Error("Invalid private group seats.");
  checkSdp(invite.description, "offer", invite.host.card);
  return invite;
}
export function groupInviteLink(value: GroupInvite) {
  const invite = checkOffer(value);
  return (
    linkPrefix +
    encodePrivateFields(PRIVATE_GROUP_INVITE_PREFIX, [
      packedContact(invite.host),
      invite.seat,
      invite.issuedAt,
      invite.expiresAt,
      invite.description.sdp,
    ])
  );
}
export function readGroupInvite(input: string): GroupInvite {
  if (input.length > maxCode + 100) throw Error("This invitation is too long.");
  let code = input.trim();
  if (code.startsWith(linkPrefix)) code = code.slice(linkPrefix.length);
  else if (code.startsWith("#")) code = code.slice(1);
  const fields = decodePrivateFields(
    code,
    PRIVATE_GROUP_INVITE_PREFIX,
    maxCode,
  );
  const [packed, seat, issuedAt, expiresAt, sdp] = fields;
  if (
    fields.length !== 5 ||
    !Array.isArray(packed) ||
    typeof packed[0] !== "string" ||
    (seat !== "guest1" && seat !== "guest2") ||
    typeof issuedAt !== "number" ||
    typeof expiresAt !== "number" ||
    typeof sdp !== "string"
  )
    throw Error("This is not a complete private group invitation.");
  return checkOffer({
    host: unpackedContact(packed, packed[0], "host"),
    seat,
    issuedAt,
    expiresAt,
    description: { type: "offer", sdp },
  });
}
export function groupReplyText(
  invite: GroupInvite,
  contact: PrivateGroupContact,
  description: PrivateGroupDescription,
  now = Date.now(),
) {
  checkGroupInviteTime(invite, now);
  validatePrivateGroupContact(contact, invite.host.card.groupId, invite.seat);
  checkSdp(description, "answer", contact);
  return encodePrivateFields(replyPrefix, [
    contact.groupId,
    contact.seat,
    invite.issuedAt,
    invite.expiresAt,
    description.sdp,
  ]);
}
export function readGroupReply(
  input: string,
  invite: GroupInvite,
  expectedContact: PrivateGroupContact,
  now = Date.now(),
): PrivateGroupDescription {
  if (input.length > maxCode + 100) throw Error("This reply is too long.");
  checkGroupInviteTime(invite, now);
  validatePrivateGroupContact(
    expectedContact,
    invite.host.card.groupId,
    invite.seat,
  );
  const fields = decodePrivateFields(input.trim(), replyPrefix, maxCode);
  const [groupId, seat, issuedAt, expiresAt, sdp] = fields;
  if (
    fields.length !== 5 ||
    groupId !== expectedContact.groupId ||
    seat !== invite.seat ||
    issuedAt !== invite.issuedAt ||
    expiresAt !== invite.expiresAt ||
    typeof sdp !== "string"
  )
    throw Error("This reply belongs to a different group or guest.");
  const description = { type: "answer" as const, sdp };
  checkSdp(description, "answer", expectedContact);
  return description;
}
