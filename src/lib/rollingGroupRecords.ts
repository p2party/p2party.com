import { validGroupId } from "./privateGroupRoster";
import { isKey, isSignature, rollingHash } from "./rollingGroupKeys";
import { VOLUNTEER_INTRO_MS } from "./volunteerLimits";

export { validGroupId as validRollingRoomId };
export const ROLLING_MAX_MEMBERS = 8;
export const ROLLING_MAX_CHAIN_BYTES = 48 * 1024;
export const ROLLING_MAX_EPOCH = 32;
export const ROLLING_GRANT_MS = VOLUNTEER_INTRO_MS;
export type RollingMember = Readonly<{
  identity: string;
  fingerprint: string;
  name?: string;
}>;
export type RollingGenesis = {
  roomId: string;
  founder: RollingMember;
  signature: string;
};
type Position = { roomId: string; parent: string; epoch: number };
export type RollingGrant = Position & {
  host: string;
  member: RollingMember;
  nonce: string;
  issuedAt: number;
  expiresAt: number;
  signature: string;
};
export type RollingProposal = Position &
  (
    | { type: "add"; grant: RollingGrant; proof: string }
    | { type: "handoff"; successor: string }
    | { type: "remove"; departed: string }
  );
export type RollingVote = {
  voter: string;
  proposal: string;
  at: number;
  signature: string;
};
export type RollingCertificate = {
  proposal: RollingProposal;
  votes: RollingVote[];
};
export type RollingChain = {
  genesis: RollingGenesis;
  certificates: RollingCertificate[];
};
export type RollingView = Readonly<{
  roomId: string;
  epoch: number;
  head: string;
  anchor: string;
  host: string;
  members: readonly RollingMember[];
}>;

export function exact(value: unknown, allowed: string[]) {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((k) => !allowed.includes(k))
  )
    throw Error("Unexpected membership record fields.");
  return value as Record<string, unknown>;
}
export function rollingDisplayName(name: unknown): string | undefined {
  if (name !== undefined && (typeof name !== "string" || name.length > 128))
    throw Error("Invalid room display name.");
  const normalized = name?.normalize("NFC").trim();
  if (
    normalized &&
    ([...normalized].length > 32 ||
      /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(normalized))
  )
    throw Error("Use up to 32 visible characters for a display name.");
  return normalized || undefined;
}
export function rollingMember(value: unknown): RollingMember {
  const { identity, fingerprint, name } = exact(value, [
    "identity",
    "fingerprint",
    "name",
  ]);
  if (!isKey(identity) || !isKey(fingerprint))
    throw Error("Invalid room identity or certificate pin.");
  const normalized = rollingDisplayName(name);
  return Object.freeze(
    normalized
      ? { identity, fingerprint, name: normalized }
      : { identity, fingerprint },
  );
}
export function memberFields(m: RollingMember) {
  return [m.identity, m.fingerprint, m.name ?? ""];
}
export function genesisRecord(value: unknown): RollingGenesis {
  const { roomId, founder, signature } = exact(value, [
    "roomId",
    "founder",
    "signature",
  ]);
  if (!validGroupId(roomId) || !isSignature(signature))
    throw Error("Invalid room genesis.");
  return { roomId, founder: rollingMember(founder), signature };
}
const time = (v: unknown): v is number =>
  typeof v === "number" &&
  Number.isSafeInteger(v) &&
  v > 0 &&
  v <= 8640000000000000;
const positionKeys = ["roomId", "parent", "epoch"];
function position({
  roomId,
  parent,
  epoch,
}: Record<string, unknown>): Position {
  if (
    !validGroupId(roomId) ||
    !isKey(parent) ||
    typeof epoch !== "number" ||
    !Number.isSafeInteger(epoch) ||
    epoch < 1 ||
    epoch > ROLLING_MAX_EPOCH
  )
    throw Error("Invalid membership epoch.");
  return { roomId, parent, epoch };
}
export const positionFields = (p: Position) => [p.roomId, p.parent, p.epoch];
export function grantRecord(value: unknown): RollingGrant {
  const raw = exact(value, [
    ...positionKeys,
    "host",
    "member",
    "nonce",
    "issuedAt",
    "expiresAt",
    "signature",
  ]);
  const { host, member, nonce, issuedAt, expiresAt, signature } = raw;
  if (
    !isKey(host) ||
    !validGroupId(nonce) ||
    !time(issuedAt) ||
    !time(expiresAt) ||
    expiresAt <= issuedAt ||
    expiresAt - issuedAt > ROLLING_GRANT_MS ||
    !isSignature(signature)
  )
    throw Error("Invalid room admission grant.");
  return {
    ...position(raw),
    host,
    member: rollingMember(member),
    nonce,
    issuedAt,
    expiresAt,
    signature,
  };
}
export function grantFields(g: Omit<RollingGrant, "signature">) {
  return [
    ...positionFields(g),
    g.host,
    memberFields(g.member),
    g.nonce,
    g.issuedAt,
    g.expiresAt,
  ];
}
export function proofFields(g: RollingGrant) {
  return [...grantFields(g), g.signature];
}
export function proposalRecord(value: unknown): RollingProposal {
  if (!value || typeof value !== "object" || !("type" in value))
    throw Error("Invalid membership proposal.");
  if (value.type === "add") {
    const raw = exact(value, [...positionKeys, "type", "grant", "proof"]);
    if (!isSignature(raw.proof)) throw Error("Invalid candidate proof.");
    return {
      ...position(raw),
      type: "add",
      grant: grantRecord(raw.grant),
      proof: raw.proof,
    };
  }
  if (value.type === "remove") {
    const raw = exact(value, [...positionKeys, "type", "departed"]);
    if (!isKey(raw.departed)) throw Error("Invalid departed room member.");
    return { ...position(raw), type: "remove", departed: raw.departed };
  }
  const raw = exact(value, [...positionKeys, "type", "successor"]);
  if (raw.type !== "handoff" || !isKey(raw.successor))
    throw Error("Invalid host succession.");
  return { ...position(raw), type: "handoff", successor: raw.successor };
}
export function rollingProposalId(value: RollingProposal) {
  const p = proposalRecord(value);
  return rollingHash("transition", [
    ...positionFields(p),
    p.type,
    ...(p.type === "add"
      ? [proofFields(p.grant), p.proof]
      : [p.type === "handoff" ? p.successor : p.departed]),
  ]);
}
export function voteRecord(value: unknown): RollingVote {
  const { voter, proposal, at, signature } = exact(value, [
    "voter",
    "proposal",
    "at",
    "signature",
  ]);
  if (!isKey(voter) || !isKey(proposal) || !time(at) || !isSignature(signature))
    throw Error("Invalid membership vote.");
  return { voter, proposal, at, signature };
}
export function certRecord(value: unknown): RollingCertificate {
  const { proposal, votes } = exact(value, ["proposal", "votes"]);
  if (
    !Array.isArray(votes) ||
    !votes.length ||
    votes.length > ROLLING_MAX_MEMBERS
  )
    throw Error("Invalid number of membership votes.");
  return { proposal: proposalRecord(proposal), votes: votes.map(voteRecord) };
}
export const rollingMajority = (size: number) => Math.floor(size / 2) + 1;
