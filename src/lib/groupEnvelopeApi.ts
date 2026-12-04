/**
 * Per-recipient envelopes for peer-hosted groups, from p2party 0.22.0.
 *
 * The group transport receives the implementation through
 * `DynamicGroupOptions.envelopes`; production code loads it from the SDK with
 * {@link sdkGroupEnvelopes}. Tests inject a stand-in with the same interface.
 */
export type {
  GroupContentKey,
  GroupEnvelopes,
  GroupEnvelopeScope,
} from "p2party/session";
import type { GroupEnvelopes, GroupEnvelopeScope } from "p2party/session";
import { SELF_HOSTED_WASM_PATH } from "../protocol/wasm";

export const GROUP_ENVELOPE_SUITE = "x25519-mlkem1024-hqc5-v510-envelope-v1";

/** The capsule names a prekey this browser no longer holds. */
export type GroupEnvelopeUnknownKeyClass = abstract new (
  ...args: never[]
) => Error;

/** The part of `p2party/session` that the group transport uses. */
export type GroupEnvelopeModule = {
  readonly GROUP_ENVELOPE_SUITE: typeof GROUP_ENVELOPE_SUITE;
  readonly GroupEnvelopeUnknownKey: GroupEnvelopeUnknownKeyClass;
  createGroupEnvelopes(scope: GroupEnvelopeScope): Promise<GroupEnvelopes>;
};

/** Sizes fixed by the suite's wire format. They bound frame budgets. */
export const GROUP_ENVELOPE_CAPSULE_BYTES = 8 + 32 + 1568 + 14421 + 12 + 48;
export const GROUP_ENVELOPE_ADVERT_ENTRY_BYTES = 8 + 32 + 1568 + 7237;
export const GROUP_ENVELOPE_MAX_STOCK = 7;

declare const __OFFLINE_GROUP__: boolean | undefined;
let loaded: Promise<GroupEnvelopeModule> | undefined;
/** Load the envelope implementation from the SDK. `createGroupEnvelopes`
 * takes no WASM bytes: it loads the session entry's module itself, so point
 * that loader at this site's pinned copy (the SDK still checks its SHA-512).
 * The loader refuses file: URLs, so the saved offline client cannot load it
 * without a network request and refuses instead. */
export function sdkGroupEnvelopes(): Promise<GroupEnvelopeModule> {
  return (loaded ??= import("p2party/session").then((sdk) => {
    if (typeof __OFFLINE_GROUP__ !== "undefined" && __OFFLINE_GROUP__)
      throw new Error(
        "The saved client cannot encrypt group messages yet. Open the group on p2party.com.",
      );
    sdk.setWasmSourceUrl(new URL(SELF_HOSTED_WASM_PATH, location.href));
    return sdk;
  }));
}
