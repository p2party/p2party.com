/**
 * Per-recipient envelopes for peer-hosted groups.
 *
 * These declarations mirror the interface that p2party 0.22.0 exports from
 * `p2party/session`. The group transport receives an implementation through
 * `DynamicGroupOptions.envelopes`, and production code loads it from the SDK
 * with {@link sdkGroupEnvelopes}. When the site moves to 0.22.0, that loader
 * becomes a typed `import("p2party/session")` and these declarations can be
 * re-exported from the SDK instead.
 */

export const GROUP_ENVELOPE_SUITE = "x25519-mlkem1024-hqc5-v510-envelope-v1";

export interface GroupEnvelopeScope {
  /** 64 bytes: the certified genesis anchor. */
  groupAnchor: Uint8Array;
  /** 64 bytes: SHA-512 of the certified message policy encoding. */
  policyDigest: Uint8Array;
  /** 64 bytes: SHA-512 digest identifying this member in the group. */
  self: Uint8Array;
  /** This member's certified group signing identity. */
  sign(message: Uint8Array): Promise<Uint8Array>;
}

export interface GroupContentKey {
  /** AES-256-GCM. Nonce = 4 zero bytes || u64 big-endian index; AAD = domain || id || u64(index). */
  seal(index: number, plaintext: Uint8Array): Promise<Uint8Array>;
  open(index: number, ciphertext: Uint8Array): Promise<Uint8Array>;
  wipe(): void;
}

export interface GroupEnvelopes {
  /** A signed batch of fresh prekeys addressed to `peer`, enough to bring its unused stock to `target` (2 or 7).
   *  Returns null when the peer already holds at least `target` unused ones. At most 7 outstanding per peer. */
  advertise(peer: Uint8Array, target: 2 | 7): Promise<Uint8Array | null>;
  /** Verify (via `verify`, the sender's certified identity) and store an advertisement addressed to this member.
   *  Rejects: wrong scope or addressee, replayed or older identifiers, more than 7 unused, bad sizes. A batch from a
   *  new generation (the peer reloaded) replaces that peer's older unused prekeys. */
  acceptAdvert(
    from: Uint8Array,
    advert: Uint8Array,
    verify: (message: Uint8Array, signature: Uint8Array) => Promise<boolean>,
  ): Promise<void>;
  available(peer: Uint8Array): number;
  /** Draw a content key and wrap it for every recipient, consuming one unused prekey of each.
   *  Waits (abortable) while any recipient's pool is empty. `id` (64 bytes) is bound into every capsule. */
  sealKey(
    id: Uint8Array,
    recipients: readonly Uint8Array[],
    signal?: AbortSignal,
  ): Promise<{
    key: GroupContentKey;
    /** Keyed by the lowercase hex member digest. */
    capsules: Map<string, Uint8Array>;
  }>;
  /** Unwrap this member's capsule. Wipes the prekey secret on success. The same (from, id) opened again
   *  returns the cached key until `release(from, id)`; cache bounded (256 entries, oldest dropped). */
  openKey(
    from: Uint8Array,
    id: Uint8Array,
    capsule: Uint8Array,
  ): Promise<GroupContentKey>;
  release(from: Uint8Array, id: Uint8Array): void;
  /** Left or removed: wipe everything about that peer. */
  dropPeer(peer: Uint8Array): void;
  /** Wipe all secrets. */
  destroy(): void;
}

/** The capsule names a prekey this browser no longer holds. */
export type GroupEnvelopeUnknownKeyClass = abstract new (
  ...args: never[]
) => Error;

/** The part of `p2party/session` that the group transport uses. */
export type GroupEnvelopeModule = {
  readonly GROUP_ENVELOPE_SUITE: string;
  readonly GroupEnvelopeUnknownKey: GroupEnvelopeUnknownKeyClass;
  createGroupEnvelopes(scope: GroupEnvelopeScope): Promise<GroupEnvelopes>;
};

/** Sizes fixed by the suite's wire format. They bound frame budgets. */
export const GROUP_ENVELOPE_CAPSULE_BYTES = 8 + 32 + 1568 + 14421 + 12 + 48;
export const GROUP_ENVELOPE_ADVERT_ENTRY_BYTES = 8 + 32 + 1568 + 7237;
export const GROUP_ENVELOPE_MAX_STOCK = 7;

/** Load the envelope implementation from the SDK. A build that bundles an
 * SDK without group envelopes cannot open a version 5 group. */
export async function sdkGroupEnvelopes(): Promise<GroupEnvelopeModule> {
  // Switch to `return import("p2party/session")` with p2party 0.22.0.
  const sdk = (await import("p2party/session")) as Partial<GroupEnvelopeModule>;
  if (
    typeof sdk.createGroupEnvelopes !== "function" ||
    typeof sdk.GroupEnvelopeUnknownKey !== "function" ||
    sdk.GROUP_ENVELOPE_SUITE !== GROUP_ENVELOPE_SUITE
  )
    throw new Error(
      "This copy of the site cannot encrypt group messages. Reload p2party.com to update it.",
    );
  return sdk as GroupEnvelopeModule;
}
