import type { RoomCallKind, RoomCallState } from "@p2party/rooms";

export type CallOffer = RoomCallState["offers"][number];

interface OfferPolicy {
  autoAccept: boolean;
  isSending: (kind: RoomCallKind) => boolean;
  isReceiving: (kind: RoomCallKind, peer: string) => boolean;
  isListening: (kind: RoomCallKind, peer: string) => boolean;
  rejected: ReadonlySet<string>;
  manuallyStopped: ReadonlySet<string>;
}

function awaitingConsent(
  { peer, kind }: CallOffer,
  policy: OfferPolicy,
): boolean {
  const key = callOfferKey(peer, kind);
  return (
    !policy.isSending(kind) &&
    policy.isReceiving(kind, peer) &&
    !policy.isListening(kind, peer) &&
    !policy.rejected.has(key) &&
    !policy.manuallyStopped.has(key)
  );
}

export const callOfferKey = (peer: string, kind: RoomCallKind): string =>
  `${peer}/${kind}`;

export function pruneOfferKeys(
  prev: ReadonlySet<string>,
  activeOffers: readonly CallOffer[],
): ReadonlySet<string> {
  if (!prev.size) return prev;
  const active = new Set(
    activeOffers.map(({ peer, kind }) => callOfferKey(peer, kind)),
  );
  const next = new Set([...prev].filter((k) => active.has(k)));
  return next.size === prev.size ? prev : next;
}

export function pendingAutoAcceptOffers(
  offers: readonly CallOffer[],
  opts: OfferPolicy,
): CallOffer[] {
  if (!opts.autoAccept) return [];
  return offers.filter((offer) => awaitingConsent(offer, opts));
}

export function shouldRingForOffers(
  offers: readonly CallOffer[],
  opts: OfferPolicy & { ringSuppressed: boolean },
): boolean {
  if (opts.ringSuppressed || opts.autoAccept) return false;
  return offers.some((offer) => awaitingConsent(offer, opts));
}

export function allRecipientsDeclined(
  peers: readonly { id: string }[],
  activeKinds: readonly RoomCallKind[],
  isDeclined: (kind: RoomCallKind, peer: string) => boolean,
  sendingCount: (kind: RoomCallKind) => number,
): boolean {
  if (!peers.length || !activeKinds.length) return false;
  if (activeKinds.some((kind) => sendingCount(kind) > 0)) return false;
  return peers.every((peer) =>
    activeKinds.every((kind) => isDeclined(kind, peer.id)),
  );
}
