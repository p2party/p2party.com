import { PUBLIC_ORIGIN } from "./resolveInviteOrigin";
import {
  decodePrivateFields,
  encodePrivateFields,
} from "./privateInviteFields";
import {
  ROLLING_GROUP_INVITE_PREFIX,
  LEGACY_ROLLING_GROUP_PREFIX,
} from "./privateGroupInviteRoute";
import { rollingMember, validRollingRoomId } from "./rollingGroupRecords";
import { isKey } from "./rollingGroupKeys";
import { ROLLING_VERSION } from "./rollingGroupProtocol";
import { fingerprint } from "./volunteerChannels";
import { VOLUNTEER_MAX_SDP } from "./volunteerLimits";
import type {
  DynamicGroupAnswer,
  DynamicGroupContact,
  DynamicGroupInvite,
} from "./dynamicGroupTransport";

const linkPrefix = PUBLIC_ORIGIN + "/#";
const replyPrefix = `p2party-private-group-reply-v${ROLLING_VERSION}.`;
const maxCode = 4 * Math.ceil((2 * VOLUNTEER_MAX_SDP + 1024) / 3);
export type LegacyRollingInvite = Omit<DynamicGroupInvite, "version"> & {
  version: 2;
};
export type RollingInvite = DynamicGroupInvite | LegacyRollingInvite;

export function rollingInviteExpired(invite: RollingInvite, now = Date.now()) {
  return now >= invite.expiresAt;
}

function packContact(member: DynamicGroupContact): (string | null)[] {
  const card = rollingMember(member);
  return [
    card.identity,
    card.fingerprint,
    card.name ? encodeURIComponent(card.name) : null,
  ];
}
function unpackContact(value: unknown): DynamicGroupContact {
  if (!Array.isArray(value) || value.length !== 3)
    throw Error("Incomplete group contact.");
  const [identity, fingerprint, encoded] = value;
  if (encoded !== null && (typeof encoded !== "string" || encoded.length > 384))
    throw Error("Invalid group member name.");
  return rollingMember({
    identity,
    fingerprint,
    ...(encoded === null ? {} : { name: decodeURIComponent(encoded) }),
  });
}
function checkSdp(
  card: DynamicGroupContact,
  description: DynamicGroupInvite["description"],
  kind: "offer" | "answer",
) {
  if (
    fingerprint(description, kind) !== card.fingerprint ||
    !/^[\t\n\r\x20-\x7e]+$/u.test(description.sdp)
  )
    throw Error("The group contact and connection certificate do not match.");
}
function rawInvite(input: string): string {
  if (input.length > maxCode + 100) throw Error("This invitation is too long.");
  const code = input.trim();
  if (code.startsWith(linkPrefix)) return code.slice(linkPrefix.length);
  return code.startsWith("#") ? code.slice(1) : code;
}
export function isRollingInvite(input: string): boolean {
  const raw = rawInvite(input);
  return (
    raw.startsWith(ROLLING_GROUP_INVITE_PREFIX) ||
    raw.startsWith(LEGACY_ROLLING_GROUP_PREFIX)
  );
}
function validateInvite<T extends RollingInvite>(invite: T): T {
  if (
    (invite.version !== ROLLING_VERSION && invite.version !== 2) ||
    !validRollingRoomId(invite.groupId) ||
    !validRollingRoomId(invite.id) ||
    !isKey(invite.anchor) ||
    !isKey(invite.head) ||
    !Number.isSafeInteger(invite.expiresAt) ||
    invite.expiresAt <= 0 ||
    invite.expiresAt > 8_640_000_000_000_000
  )
    throw Error("Invalid invitation details.");
  checkSdp(invite.coordinator, invite.description, "offer");
  return invite;
}
export function rollingInviteLink(value: RollingInvite): string {
  const invite = validateInvite(value);
  return (
    linkPrefix +
    encodePrivateFields(
      invite.version === ROLLING_VERSION
        ? ROLLING_GROUP_INVITE_PREFIX
        : LEGACY_ROLLING_GROUP_PREFIX,
      [
        ...(invite.version === ROLLING_VERSION ? [ROLLING_VERSION] : []),
        invite.groupId,
        invite.id,
        invite.anchor,
        invite.head,
        invite.expiresAt,
        packContact(invite.coordinator),
        invite.description.sdp,
      ],
    )
  );
}
export function readRollingInvite(input: string): RollingInvite {
  const raw = rawInvite(input);
  const legacy = raw.startsWith(LEGACY_ROLLING_GROUP_PREFIX);
  const fields = decodePrivateFields(
    raw,
    legacy ? LEGACY_ROLLING_GROUP_PREFIX : ROLLING_GROUP_INVITE_PREFIX,
    maxCode,
  );
  if (!legacy && fields.shift() !== ROLLING_VERSION)
    throw Error("Invalid private group protocol version.");
  const [groupId, id, anchor, head, expiresAt, contact, sdp] = fields;
  if (
    fields.length !== 7 ||
    !validRollingRoomId(groupId) ||
    !validRollingRoomId(id) ||
    typeof anchor !== "string" ||
    typeof head !== "string" ||
    typeof expiresAt !== "number" ||
    typeof sdp !== "string"
  )
    throw Error("This is not a complete group invitation.");
  return validateInvite({
    version: legacy ? 2 : ROLLING_VERSION,
    groupId,
    id,
    anchor,
    head,
    expiresAt,
    coordinator: unpackContact(contact),
    description: { type: "offer", sdp },
  });
}
function validateReply(
  answer: DynamicGroupAnswer,
  invite: DynamicGroupInvite,
  now: number,
) {
  if (
    rollingInviteExpired(invite, now) ||
    invite.version !== ROLLING_VERSION ||
    answer.version !== ROLLING_VERSION ||
    answer.id !== invite.id ||
    answer.groupId !== invite.groupId ||
    answer.member.identity === invite.coordinator.identity ||
    answer.member.fingerprint === invite.coordinator.fingerprint
  )
    throw Error("This reply does not match the current invitation.");
  checkSdp(answer.member, answer.description, "answer");
}
export function rollingReplyText(
  answer: DynamicGroupAnswer,
  invite: DynamicGroupInvite,
  now = Date.now(),
): string {
  validateReply(answer, invite, now);
  return encodePrivateFields(replyPrefix, [
    ROLLING_VERSION,
    answer.groupId,
    answer.id,
    invite.anchor,
    invite.head,
    packContact(answer.member),
    answer.description.sdp,
  ]);
}
export function readRollingReply(
  input: string,
  invite: DynamicGroupInvite,
  now = Date.now(),
): DynamicGroupAnswer {
  if (input.length > maxCode + 100) throw Error("This reply is too long.");
  const fields = decodePrivateFields(input.trim(), replyPrefix, maxCode);
  const [version, groupId, id, anchor, head, contact, sdp] = fields;
  if (
    fields.length !== 7 ||
    version !== ROLLING_VERSION ||
    groupId !== invite.groupId ||
    id !== invite.id ||
    anchor !== invite.anchor ||
    head !== invite.head ||
    typeof sdp !== "string"
  )
    throw Error("This reply belongs to a different invitation.");
  const answer: DynamicGroupAnswer = {
    version: ROLLING_VERSION,
    groupId: invite.groupId,
    id: invite.id,
    member: unpackContact(contact),
    description: { type: "answer", sdp },
  };
  validateReply(answer, invite, now);
  return answer;
}
