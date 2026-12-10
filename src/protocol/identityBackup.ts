import p2party from "./sdk";
import { requireSigningAlgorithm } from "./contactSigning";

import type {
  CreatedRecoverableIdentity,
  CreateRecoverableIdentityOptions,
  IdentityBackupStatus,
  IdentityDerivation,
  MnemonicValidation,
  RestoredIdentity,
} from "@p2party/session/identity";

export type {
  CreatedRecoverableIdentity,
  CreateRecoverableIdentityOptions,
  IdentityBackupStatus,
  IdentityDerivation,
  MnemonicValidation,
  RestoredIdentity,
};

/**
 * Check a phrase's words without hashing it: length, and membership of the
 * wordlist. Cheap enough to run on every keystroke.
 *
 * The `reason` it hands back quotes the offending word and its position (`Word
 * 3, "zzz", is not in the wordlist.`), so it is part of the user's phrase:
 * render it beside the input and put it nowhere else — never `console.*`,
 * telemetry or a crash report.
 */
export const validateMnemonicWords = (words: string): MnemonicValidation =>
  p2party.validateMnemonicWords(words);

/**
 * The current identity, and whether a recovery phrase can reproduce it.
 *
 * An identity created before this feature existed reports `null`, not
 * `"random"` — nothing recorded its provenance — and it is the common case for
 * every user this feature exists for. Either way it cannot be exported, only
 * replaced. `publicKey` is empty when there is no identity at all, which is how
 * "not created yet" is told apart from "created, unrecoverable".
 */
export const getIdentityBackupStatus = (): Promise<IdentityBackupStatus> =>
  p2party.getIdentityBackupStatus();

/**
 * Whether a recovery phrase can reproduce the identity a status describes.
 *
 * The one place the three-valued `derivation` is collapsed, so no caller has to
 * remember that `null` and `"random"` mean the same thing. A dialog keyed on
 * `derivation === "random"` would hide the offer to switch to a recoverable
 * identity from every identity that predates the feature.
 */
export const identityIsRecoverable = (status: IdentityBackupStatus): boolean =>
  status.derivation === "mnemonic";

/**
 * Replace the current identity with a fresh recoverable one and return the
 * phrase that restores it. Signaling is left disconnected; reconnect after.
 */
export const createRecoverableIdentity = async (
  options?: CreateRecoverableIdentityOptions,
): Promise<CreatedRecoverableIdentity> => {
  requireSigningAlgorithm(options?.signingSuite ?? "Ed25519");
  return p2party.createRecoverableIdentity(options);
};

/**
 * Adopt the identity a phrase encodes, in place of the current one. An invalid
 * phrase rejects before anything is disconnected, so a typo costs nothing.
 * Signaling is left disconnected; reconnect after.
 */
export const restoreIdentityFromMnemonic = async (
  mnemonic: string,
  password?: string,
  signingSuite?: CreateRecoverableIdentityOptions["signingSuite"],
): Promise<RestoredIdentity> => {
  requireSigningAlgorithm(signingSuite ?? "Ed25519");
  return p2party.restoreIdentityFromMnemonic(mnemonic, password, signingSuite);
};

/**
 * What to show for a bad phrase anywhere the error's own message must not go.
 *
 * It quotes nothing, so it is safe in a toast, a log line or a report; the
 * message that names the word stays in the form field.
 */
export const INVALID_RECOVERY_PHRASE_MESSAGE =
  "That recovery phrase is not valid.";

/**
 * Whether a rejection was a bad phrase rather than a storage or transport
 * failure — the difference between keeping the user in the form and telling
 * them something broke.
 *
 * The matched error's `message` is the validation reason, which quotes a word
 * of the user's phrase and its position (`Word 3, "zzz", is not in the
 * wordlist.`). It is secret material: show it in the form field next to the
 * input and nowhere else — never `console.*`, telemetry or a crash report. Any
 * path that reports generically uses `INVALID_RECOVERY_PHRASE_MESSAGE`, so the
 * raw reason keeps a single destination.
 */
export const isInvalidRecoveryPhraseError = (error: unknown): boolean =>
  error instanceof Error && error.name === "InvalidRecoveryPhraseError";
