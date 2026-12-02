import {
  generateSessionIdentity,
  generateSessionAgreementKey,
  generateContactSigningKey,
  signingIdentityId,
  readSigningIdentityId,
  type ContactSigningKey,
  type GeneratedSessionIdentity,
  type SessionAgreementKey,
  type SessionContactAuthentication,
} from "p2party/session";
import { setAllowedIdentitySigningSuites } from "p2party/session";
import {
  enabledSigningAlgorithms,
  requireSigningAlgorithm,
  defaultSigningAlgorithm,
  identityAlgorithm,
  nativeContactProvider,
  type SigningAlgorithm,
} from "../protocol/contactSigning";
import { hex, unhex } from "./volunteerChannels";

setAllowedIdentitySigningSuites(enabledSigningAlgorithms);
// A saved group file has its own origin and cannot read the website's account.
declare const __OFFLINE_GROUP__: boolean | undefined;
async function signingPreference(): Promise<SigningAlgorithm> {
  if (typeof __OFFLINE_GROUP__ === "undefined" || !__OFFLINE_GROUP__) {
    const { default: sdk } = await import("../protocol/sdk");
    const { publicKey } = await sdk.getIdentityBackupStatus();
    if (publicKey) return identityAlgorithm(publicKey);
  }
  return defaultSigningAlgorithm;
}

export type GroupIdentity =
  | GeneratedSessionIdentity
  | (SessionAgreementKey & { contact: ContactSigningKey });
export async function freshGroupIdentity(
  wasmBinary: Uint8Array | ArrayBuffer,
  selected?: SigningAlgorithm,
): Promise<GroupIdentity> {
  const suite = selected ?? (await signingPreference());
  requireSigningAlgorithm(suite);
  if (suite === "Ed25519") return generateSessionIdentity({ wasmBinary });
  const provider = await nativeContactProvider();
  const keys = await generateSessionAgreementKey({ wasmBinary });
  try {
    return {
      ...keys,
      contact: await generateContactSigningKey(suite, provider),
    };
  } catch (error) {
    keys.x25519SecretKey.fill(0);
    throw error;
  }
}
export function groupIdentityId(identity: GroupIdentity): string {
  return signingIdentityId(
    "contact" in identity ? identity.contact : hex(identity.ed25519PublicKey),
  );
}
export function wipeGroupIdentity(identity: GroupIdentity) {
  if ("contact" in identity) identity.contact.seed.fill(0);
  else identity.ed25519SecretKey.fill(0);
  identity.x25519SecretKey.fill(0);
}
export async function groupPeerAuthentication(
  identity: GroupIdentity,
  peerId: string,
) {
  const parsed = readSigningIdentityId(peerId);
  if (!parsed) throw new Error("Invalid group signing identity.");
  const local = "contact" in identity ? identity.contact : undefined;
  const peer = parsed.credential;
  requireSigningAlgorithm(local?.suite ?? "Ed25519");
  requireSigningAlgorithm(peer?.suite ?? "Ed25519");
  const contactAuthentication: SessionContactAuthentication | undefined =
    local || peer
      ? { local, peer, provider: await nativeContactProvider() }
      : undefined;
  return {
    peerIdentityEd25519PublicKey: peer ? undefined : unhex(parsed.publicKey),
    contactAuthentication,
  };
}
