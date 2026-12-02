import {
  contactSuites,
  isContactPqSuite,
  readSigningIdentityId,
  type IdentitySigningSuite,
} from "p2party/contact-verifier";
import { signingAlgorithmEnabled } from "../lib/inviteProblems";

export type SigningAlgorithm = IdentitySigningSuite;
export const signingAlgorithms: readonly SigningAlgorithm[] = [
  "Ed25519",
  ...Object.keys(contactSuites).filter(isContactPqSuite),
];
export const enabledSigningAlgorithms = signingAlgorithms.filter((suite) =>
  signingAlgorithmEnabled(suite),
);
export const defaultSigningAlgorithm = enabledSigningAlgorithms[0] ?? "Ed25519";

export function identityAlgorithm(id: string): SigningAlgorithm {
  const identity = readSigningIdentityId(id);
  if (!identity) throw new Error("Unrecognized signing identity.");
  return identity.credential?.suite ?? "Ed25519";
}
export function shortSigningIdentity(id: string) {
  return identityAlgorithm(id) + " · " + id.slice(0, 16) + "…";
}

export function recoveryDetails(
  suite: SigningAlgorithm,
  words: string,
): string {
  return suite + "\n" + words;
}

export function readRecoveryDetails(text: string): {
  suite?: SigningAlgorithm;
  words: string;
} {
  const newline = text.indexOf("\n");
  const suite = text.slice(0, newline).trim();
  if (newline >= 0 && (suite === "Ed25519" || isContactPqSuite(suite)))
    return { suite, words: text.slice(newline + 1).trim() };
  return { words: text };
}
export function requireSigningAlgorithm(suite: SigningAlgorithm) {
  if (!signingAlgorithmEnabled(suite))
    throw new Error(
      suite +
        " is retired in this release. Choose an enabled signing algorithm.",
    );
}
// A saved group file has its own origin and cannot read the website's account.
declare const __OFFLINE_GROUP__: boolean | undefined;
export async function signingPreference(): Promise<SigningAlgorithm> {
  if (typeof __OFFLINE_GROUP__ === "undefined" || !__OFFLINE_GROUP__) {
    const { getIdentityBackupStatus } = await import("./identityBackup");
    const { publicKey } = await getIdentityBackupStatus();
    if (publicKey) return identityAlgorithm(publicKey);
  }
  return defaultSigningAlgorithm;
}
export const nativeContactProvider = () =>
  import("@p2party/ledger-client/crypto");
