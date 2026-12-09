import type { RoomCallKind } from "@p2party/rooms";

export interface CallOffer {
  peer: string;
  kind: RoomCallKind;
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
  opts: {
    autoAccept: boolean;
    isSending: (kind: RoomCallKind) => boolean;
    isReceiving: (kind: RoomCallKind, peer: string) => boolean;
    isListening: (kind: RoomCallKind, peer: string) => boolean;
    rejected: ReadonlySet<string>;
    manuallyStopped: ReadonlySet<string>;
  },
): CallOffer[] {
  if (!opts.autoAccept) return [];
  return offers.filter(({ peer, kind }) => {
    const key = callOfferKey(peer, kind);
    return (
      !opts.isSending(kind) &&
      opts.isReceiving(kind, peer) &&
      !opts.isListening(kind, peer) &&
      !opts.rejected.has(key) &&
      !opts.manuallyStopped.has(key)
    );
  });
}

export function shouldRingForOffers(
  offers: readonly CallOffer[],
  opts: {
    ringSuppressed: boolean;
    autoAccept: boolean;
    isSending: (kind: RoomCallKind) => boolean;
    isReceiving: (kind: RoomCallKind, peer: string) => boolean;
    isListening: (kind: RoomCallKind, peer: string) => boolean;
    rejected: ReadonlySet<string>;
    manuallyStopped: ReadonlySet<string>;
  },
): boolean {
  if (opts.ringSuppressed || opts.autoAccept) return false;
  return offers.some(({ peer, kind }) => {
    const key = callOfferKey(peer, kind);
    return (
      !opts.isSending(kind) &&
      opts.isReceiving(kind, peer) &&
      !opts.isListening(kind, peer) &&
      !opts.rejected.has(key) &&
      !opts.manuallyStopped.has(key)
    );
  });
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
