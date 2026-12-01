import { hex } from "./volunteerChannels";
import {
  isKey,
  isSignature,
  rollingBytes,
  rollingHash,
  verifyRollingSignature,
  type RollingSigner,
} from "./rollingGroupKeys";
import {
  validRollingRoomId,
  ROLLING_GRANT_MS,
  ROLLING_MAX_EPOCH,
  ROLLING_MAX_MEMBERS,
  ROLLING_MAX_CHAIN_BYTES,
  exact,
  rollingMember,
  memberFields,
  genesisRecord,
  grantRecord,
  grantFields,
  proofFields,
  proposalRecord,
  rollingProposalId,
  voteRecord,
  certRecord,
  rollingMajority,
  type RollingMember,
  type RollingChain,
  type RollingGenesis,
  type RollingView,
  type RollingGrant,
  type RollingProposal,
  type RollingVote,
  type RollingCertificate,
} from "./rollingGroupRecords";
export { createRollingSigner, type RollingSigner } from "./rollingGroupKeys";
export {
  validRollingRoomId,
  ROLLING_GRANT_MS,
  ROLLING_MAX_EPOCH,
  ROLLING_MAX_MEMBERS,
  ROLLING_MAX_CHAIN_BYTES,
  rollingMember,
  rollingDisplayName,
  rollingProposalId,
  rollingMajority,
  type RollingMember,
  type RollingGenesis,
  type RollingChain,
  type RollingView,
  type RollingGrant,
  type RollingProposal,
  type RollingVote,
  type RollingCertificate,
} from "./rollingGroupRecords";

type History = {
  retired: ReadonlySet<string>;
  retiredPins: ReadonlySet<string>;
  bytes: number;
  previous?: RollingView;
};
const histories = new WeakMap<RollingView, History>();
type LockedVote = {
  epoch: number;
  parent: string;
  proposal: string;
  at: number;
  result?: Promise<RollingVote>;
};
type LocalJournal = {
  anchor: string;
  seen?: { epoch: number; head: string };
  lock?: LockedVote;
};
// Only locally used room identities enter this map. Keep one public vote
// reservation per identity for the tab's lifetime, even across signer wrappers.
const localJournals = new Map<string, LocalJournal>();
const size = (record: unknown) =>
  new TextEncoder().encode(JSON.stringify(record)).length;
// Signers may present different sufficient vote subsets for the same head.
// Charge a deterministic upper bound so every replica makes the same capacity
// decision and every accepted history fits in the portable representation.
const maxVoteBytes = size({
  voter: "0".repeat(64),
  proposal: "0".repeat(64),
  at: 8640000000000000,
  signature: "0".repeat(128),
});
function historyBytesAfter(view: RollingView, p: RollingProposal) {
  const eligibleCount = view.members.length - (p.type === "add" ? 0 : 1);
  const certificateBytes =
    size({ proposal: p, votes: [] }) +
    eligibleCount * maxVoteBytes +
    eligibleCount -
    1;
  return history(view).bytes + certificateBytes + (view.epoch ? 1 : 0);
}
function history(view: RollingView) {
  const h = histories.get(view);
  if (!h) throw Error("Verify the membership chain before using this view.");
  return h;
}
export function assertRollingView(view: RollingView): void {
  history(view);
}
export type RollingEpochContext = Readonly<{
  roomId: string;
  anchor: string;
  epoch: number;
  head: string;
}>;
export const rollingEpochKeys = ["roomId", "anchor", "epoch", "head"];
export function rollingContext(view: RollingView): RollingEpochContext {
  history(view);
  return {
    roomId: view.roomId,
    anchor: view.anchor,
    epoch: view.epoch,
    head: view.head,
  };
}
export function checkRollingContext(
  view: RollingView,
  raw: Record<string, unknown>,
) {
  const c = rollingContext(view);
  if (
    raw.roomId !== c.roomId ||
    raw.anchor !== c.anchor ||
    raw.epoch !== c.epoch ||
    raw.head !== c.head
  )
    throw Error("The group record belongs to another room or epoch.");
  return c;
}
export function rollingContextFields(c: RollingEpochContext) {
  return [c.roomId, c.anchor, c.epoch, c.head];
}
export function requireRollingMember(view: RollingView, id: unknown): string {
  if (!isKey(id) || !view.members.some((m) => m.identity === id))
    throw Error("The record names an uncertified member.");
  return id;
}
function verified(view: RollingView, h: History) {
  if (h.bytes > ROLLING_MAX_CHAIN_BYTES)
    throw Error("The room membership history exceeds the portable limit.");
  Object.freeze(view.members);
  Object.freeze(view);
  histories.set(view, h);
  return view;
}
function bind(signer: RollingSigner, anchor: string) {
  const old = localJournals.get(signer.identity);
  if (old && old.anchor !== anchor)
    throw Error("Generate a fresh signing identity for each room.");
  if (old) return old;
  const journal: LocalJournal = { anchor };
  localJournals.set(signer.identity, journal);
  return journal;
}
function currentJournal(signer: RollingSigner, view: RollingView) {
  history(view);
  const journal = bind(signer, view.anchor);
  const seen = journal.seen;
  if (seen) {
    if (view.epoch < seen.epoch)
      throw Error("This key has already observed a later certified epoch.");
    let ancestor = view;
    while (ancestor.epoch > seen.epoch) ancestor = history(ancestor).previous!;
    if (ancestor.head !== seen.head)
      throw Error("The new membership view conflicts with a certified epoch.");
  }
  journal.seen = { epoch: view.epoch, head: view.head };
  return journal;
}
/** Install the verified head before processing further control messages. This
 * also fences an old coordinator if it never voted for its own retirement. */
export function observeRollingView(
  signer: RollingSigner,
  view: RollingView,
): void {
  currentJournal(signer, view);
}
function next(view: RollingView) {
  history(view);
  if (view.epoch >= ROLLING_MAX_EPOCH)
    throw Error("The room has reached its membership history limit.");
  return { roomId: view.roomId, parent: view.head, epoch: view.epoch + 1 };
}
function context(
  view: RollingView,
  p: { roomId: string; parent: string; epoch: number },
) {
  const wanted = next(view);
  if (
    p.roomId !== wanted.roomId ||
    p.parent !== wanted.parent ||
    p.epoch !== wanted.epoch
  )
    throw Error(
      "The membership change does not extend the current room epoch.",
    );
}
function genesisFields(roomId: string, member: RollingMember) {
  return [roomId, memberFields(member)];
}
export async function createRollingGenesis(
  roomId: string,
  founder: RollingMember,
  signer: RollingSigner,
): Promise<RollingChain> {
  const member = rollingMember(founder);
  if (!validRollingRoomId(roomId) || member.identity !== signer.identity)
    throw Error("Invalid founding room identity.");
  const fields = genesisFields(roomId, member);
  bind(signer, await rollingHash("genesis", fields));
  const signature = await signer.sign(rollingBytes("founder", fields));
  return { genesis: { roomId, founder: member, signature }, certificates: [] };
}
async function initialView(g: RollingGenesis, expectedAnchor?: string) {
  const fields = genesisFields(g.roomId, g.founder);
  const anchor = await rollingHash("genesis", fields);
  if (expectedAnchor !== undefined && anchor !== expectedAnchor)
    throw Error("This chain has a different founding contact.");
  await verifyRollingSignature(
    g.founder.identity,
    rollingBytes("founder", fields),
    g.signature,
  );
  return verified(
    {
      roomId: g.roomId,
      host: g.founder.identity,
      epoch: 0,
      head: anchor,
      anchor,
      members: [g.founder],
    },
    {
      retired: new Set(),
      retiredPins: new Set(),
      bytes: size({ genesis: g, certificates: [] }),
    },
  );
}

function eligible(view: RollingView, member: RollingMember) {
  const h = history(view);
  if (view.members.length >= ROLLING_MAX_MEMBERS)
    throw Error("The room is full.");
  if (
    view.members.some(
      (m) =>
        m.identity === member.identity || m.fingerprint === member.fingerprint,
    ) ||
    h.retired.has(member.identity) ||
    h.retiredPins.has(member.fingerprint)
  )
    throw Error("Use a fresh identity and certificate for this seat.");
}
function inWindow(g: RollingGrant, at: number) {
  if (at < g.issuedAt || at >= g.expiresAt)
    throw Error("The guest authorization is outside its time window.");
}
async function checkGrant(view: RollingView, g: RollingGrant) {
  context(view, g);
  eligible(view, g.member);
  if (g.host !== view.host)
    throw Error("Only the current coordinator can authorize an addition.");
  await verifyRollingSignature(
    view.host,
    rollingBytes("authorize-add", grantFields(g)),
    g.signature,
  );
}
export async function authorizeRollingJoin(
  view: RollingView,
  candidate: RollingMember,
  hostSigner: RollingSigner,
): Promise<RollingGrant> {
  const at = next(view),
    member = rollingMember(candidate);
  if (view.host !== hostSigner.identity)
    throw Error("Only the current coordinator can authorize an addition.");
  eligible(view, member);
  currentJournal(hostSigner, view);
  const issuedAt = Date.now();
  const grant = {
    ...at,
    host: view.host,
    member,
    nonce: hex(crypto.getRandomValues(new Uint8Array(16))),
    issuedAt,
    expiresAt: issuedAt + ROLLING_GRANT_MS,
  };
  return {
    ...grant,
    signature: await hostSigner.sign(
      rollingBytes("authorize-add", grantFields(grant)),
    ),
  };
}
export async function proveRollingJoin(
  view: RollingView,
  value: RollingGrant,
  candidateSigner: RollingSigner,
): Promise<RollingProposal> {
  const grant = grantRecord(value);
  await checkGrant(view, grant);
  inWindow(grant, Date.now());
  if (grant.member.identity !== candidateSigner.identity)
    throw Error("This authorization belongs to a different candidate.");
  currentJournal(candidateSigner, view);
  const proof = await candidateSigner.sign(
    rollingBytes("accept-add", proofFields(grant)),
  );
  return { ...next(view), type: "add", grant, proof };
}
function departurePosition(view: RollingView) {
  const at = next(view);
  if (view.members.length - 1 < rollingMajority(view.members.length))
    throw Error("The survivors cannot form the previous room's majority.");
  return at;
}
export function rollingHandoff(
  view: RollingView,
): Extract<RollingProposal, { type: "handoff" }> {
  const at = departurePosition(view);
  const survivors = view.members
    .filter((m) => m.identity !== view.host)
    .map((m) => m.identity)
    .sort();
  return { ...at, type: "handoff", successor: survivors[0] };
}
export function rollingDeparture(
  view: RollingView,
  departed: string,
): Extract<RollingProposal, { type: "remove" }> {
  const at = departurePosition(view);
  if (
    departed === view.host ||
    !view.members.some((m) => m.identity === departed)
  )
    throw Error("Removal requires a current non-coordinator member.");
  return { ...at, type: "remove", departed };
}
async function checkProposal(view: RollingView, p: RollingProposal) {
  context(view, p);
  if (historyBytesAfter(view, p) > ROLLING_MAX_CHAIN_BYTES)
    throw Error("The room membership history exceeds the portable limit.");
  if (p.type === "handoff") {
    const expected = rollingHandoff(view);
    if (p.successor !== expected.successor)
      throw Error("Handoff requires the designated remaining member.");
    return;
  }
  if (p.type === "remove") {
    rollingDeparture(view, p.departed);
    return;
  }
  await checkGrant(view, p.grant);
  await verifyRollingSignature(
    p.grant.member.identity,
    rollingBytes("accept-add", proofFields(p.grant)),
    p.proof,
  );
}
export async function verifyRollingProposal(
  view: RollingView,
  value: unknown,
): Promise<RollingProposal> {
  const p = proposalRecord(value);
  await checkProposal(view, p);
  if (p.type === "add") inWindow(p.grant, Date.now());
  return p;
}

function canVote(view: RollingView, p: RollingProposal, voter: string) {
  if (
    !view.members.some((m) => m.identity === voter) ||
    (p.type === "handoff" && view.host === voter) ||
    (p.type === "remove" && p.departed === voter)
  )
    throw Error("Only eligible previous members can cast votes.");
}
function voteFields(v: { voter: string; proposal: string; at: number }) {
  return [v.proposal, v.voter, v.at];
}
function checkVote(
  view: RollingView,
  p: RollingProposal,
  head: string,
  v: RollingVote,
) {
  canVote(view, p, v.voter);
  if (v.proposal !== head)
    throw Error("The vote belongs to a different change.");
  if (p.type === "add") inWindow(p.grant, v.at);
}
const checkVoteSignature = (v: RollingVote) =>
  verifyRollingSignature(
    v.voter,
    rollingBytes("vote", voteFields(v)),
    v.signature,
  );
export async function verifyRollingVote(
  view: RollingView,
  proposal: RollingProposal,
  value: unknown,
): Promise<RollingVote> {
  const p = proposalRecord(proposal),
    v = voteRecord(value);
  await checkProposal(view, p);
  checkVote(view, p, await rollingProposalId(p), v);
  await checkVoteSignature(v);
  return v;
}
export type RollingVoter = {
  vote(
    view: RollingView,
    proposal: RollingProposal,
    options?: {
      hostDisconnected?: boolean;
      disconnectedMember?: string;
      signedLeave?: RollingLeave;
    },
  ): Promise<RollingVote>;
};
export type RollingLeave = RollingEpochContext &
  Readonly<{ from: string; signature: string }>;
export async function signRollingLeave(
  view: RollingView,
  signer: RollingSigner,
): Promise<RollingLeave> {
  const c = rollingContext(view),
    from = requireRollingMember(view, signer.identity);
  observeRollingView(signer, view);
  const signature = await signer.sign(
    rollingBytes("withdraw-room-member", [...rollingContextFields(c), from]),
  );
  return Object.freeze({ ...c, from, signature });
}
export async function verifyRollingLeave(
  view: RollingView,
  value: unknown,
): Promise<RollingLeave> {
  const raw = exact(value, [...rollingEpochKeys, "from", "signature"]);
  const c = checkRollingContext(view, raw),
    from = requireRollingMember(view, raw.from);
  const { signature } = raw;
  if (!isSignature(signature))
    throw Error("Invalid voluntary departure signature.");
  await verifyRollingSignature(
    from,
    rollingBytes("withdraw-room-member", [...rollingContextFields(c), from]),
    signature,
  );
  return Object.freeze({ ...c, from, signature });
}
const voters = new WeakMap<RollingSigner, RollingVoter>();
export function createRollingVoter(signer: RollingSigner): RollingVoter {
  const existing = voters.get(signer);
  if (existing) return existing;
  const voter: RollingVoter = {
    async vote(view, value, options) {
      const p = proposalRecord(value);
      await checkProposal(view, p);
      canVote(view, p, signer.identity);
      if (
        (p.type === "handoff" && options?.hostDisconnected !== true) ||
        (p.type === "remove" && options?.disconnectedMember !== p.departed)
      ) {
        const departed = p.type === "handoff" ? view.host : p.departed;
        if (
          !options?.signedLeave ||
          (await verifyRollingLeave(view, options.signedLeave)).from !==
            departed
        )
          throw Error(
            "Observe this member disconnect on your authenticated link or verify its own signed departure.",
          );
      }
      const id = await rollingProposalId(p),
        at = Date.now();
      if (p.type === "add") inWindow(p.grant, at);
      const journal = currentJournal(signer, view);
      let locked = journal.lock;
      if (locked && p.epoch <= locked.epoch) {
        if (
          p.epoch !== locked.epoch ||
          p.parent !== locked.parent ||
          id !== locked.proposal
        )
          throw Error("This key has already voted for this or a later epoch.");
      } else {
        locked = { epoch: p.epoch, parent: p.parent, proposal: id, at };
        journal.lock = locked;
      }
      if (locked.result) return locked.result;
      // Reserve synchronously before invoking the signer, including when calls
      // overlap or native signing fails. Retry only the exact recorded choice.
      const fields = { voter: signer.identity, proposal: id, at: locked.at };
      const reservation = locked;
      locked.result = Promise.resolve()
        .then(async () =>
          Object.freeze({
            ...fields,
            signature: await signer.sign(
              rollingBytes("vote", voteFields(fields)),
            ),
          }),
        )
        .catch((error: unknown) => {
          reservation.result = undefined;
          throw error;
        });
      return locked.result;
    },
  };
  voters.set(signer, voter);
  return voter;
}

async function checked(view: RollingView, c: RollingCertificate) {
  const p = c.proposal;
  await checkProposal(view, p);
  const head = await rollingProposalId(p);
  const voters = new Set<string>();
  for (const v of c.votes) {
    checkVote(view, p, head, v);
    if (voters.has(v.voter)) throw Error("A membership vote is duplicated.");
    voters.add(v.voter);
  }
  const adding = p.type === "add",
    oldMajority = rollingMajority(view.members.length);
  const incomingSize = view.members.length + (adding ? 1 : -1);
  // The candidate's proof explicitly accepts this exact grant, predecessor
  // and resulting single addition. It is counted only in the incoming set.
  if (
    voters.size < oldMajority ||
    voters.size + (adding ? 1 : 0) < rollingMajority(incomingSize) ||
    !voters.has(p.type === "handoff" ? p.successor : view.host)
  )
    throw Error(
      "The change lacks the required old and new majorities or their coordinator.",
    );
  await Promise.all(c.votes.map(checkVoteSignature));
  const h = history(view);
  let retired = h.retired,
    retiredPins = h.retiredPins;
  let host = view.host,
    members: RollingMember[];
  if (p.type === "add") members = [...view.members, p.grant.member];
  else {
    const leaving = p.type === "handoff" ? view.host : p.departed;
    const departed = view.members.find((m) => m.identity === leaving)!;
    retired = new Set([...retired, departed.identity]);
    retiredPins = new Set([...retiredPins, departed.fingerprint]);
    members = view.members.filter((m) => m.identity !== leaving);
    if (p.type === "handoff") host = p.successor;
  }
  return verified(
    {
      roomId: view.roomId,
      epoch: p.epoch,
      head,
      anchor: view.anchor,
      host,
      members,
    },
    { bytes: historyBytesAfter(view, p), retired, retiredPins, previous: view },
  );
}
export async function certifyRollingChange(
  view: RollingView,
  proposal: RollingProposal,
  votes: readonly RollingVote[],
): Promise<RollingCertificate> {
  const cert = certRecord({ proposal, votes });
  await checked(view, cert);
  return cert;
}
export function applyRollingCertificate(
  view: RollingView,
  certificate: RollingCertificate,
): Promise<RollingView> {
  return checked(view, certRecord(certificate));
}
/** Pin both the genesis and invitation head for a newcomer. Existing members
 * advance their current verified view with applyRollingCertificate. */
export async function verifyRollingChain(
  value: unknown,
  anchor?: string,
  expectedHead?: string,
): Promise<RollingView> {
  const { genesis, certificates } = exact(value, ["genesis", "certificates"]);
  if (
    (anchor !== undefined && !isKey(anchor)) ||
    (expectedHead !== undefined && !isKey(expectedHead)) ||
    !Array.isArray(certificates) ||
    certificates.length > ROLLING_MAX_EPOCH
  )
    throw Error("Invalid room membership history.");
  const g = genesisRecord(genesis),
    certs = certificates.map(certRecord);
  if (size({ genesis: g, certificates: certs }) > ROLLING_MAX_CHAIN_BYTES)
    throw Error("The room membership history exceeds the portable limit.");
  let view = await initialView(g, anchor);
  for (const c of certs) view = await checked(view, c);
  if (expectedHead !== undefined && view.head !== expectedHead)
    throw Error("The chain does not match the invited epoch.");
  return view;
}
