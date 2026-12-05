import { SELF_HOSTED_WASM_PATH } from "../../src/protocol/wasm";
import { expect } from "bun:test";
import { readFileSync } from "node:fs";
import { generateSessionIdentity } from "p2party/session";
import {
  applyRollingCertificate,
  authorizeRollingJoin,
  certifyRollingChange,
  createRollingGenesis,
  createRollingSigner,
  createRollingVoter,
  proveRollingJoin,
  proveRollingSeat,
  verifyRollingChain,
  type RollingChain,
  type RollingProposal,
  type RollingView,
} from "../../src/lib/rollingGroupMembership";

const wasmBinary = readFileSync(
  new URL("../../public" + SELF_HOSTED_WASM_PATH, import.meta.url),
);
export const randomHex = (n: number) =>
  Buffer.from(crypto.getRandomValues(new Uint8Array(n))).toString("hex");
export async function member(name: string) {
  const keys = await generateSessionIdentity({ wasmBinary });
  const signer = await createRollingSigner(keys);
  expect(await createRollingSigner(keys)).toBe(signer);
  keys.ed25519SecretKey.fill(0);
  keys.x25519SecretKey.fill(0);
  return {
    signer,
    voter: createRollingVoter(signer),
    card: { identity: signer.identity, fingerprint: randomHex(32), name },
  };
}
export type Device = Awaited<ReturnType<typeof member>>;
export async function admission(
  view: RollingView,
  host: Device,
  guest: Device,
) {
  const g = await authorizeRollingJoin(view, guest.card, host.signer);
  const p = await proveRollingJoin(view, g, guest.signer);
  if (p.type !== "add") throw Error();
  return p;
}
export async function register(
  chain: RollingChain,
  view: RollingView,
  devices: Device[],
  guest: Device,
) {
  const host = devices.find((d) => d.card.identity === view.host)!;
  const added = await certify(
    chain,
    view,
    devices,
    await admission(view, host, guest),
  );
  // The room has added a newcomer; its proof that it learned so makes it a
  // member. A paused member returns straight to the seat it took before.
  return added.arriving
    ? certify(
        chain,
        added,
        devices,
        await proveRollingSeat(added, guest.signer),
      )
    : added;
}
/** Every device votes for the change and the chain takes its certificate. */
export async function certify(
  chain: RollingChain,
  view: RollingView,
  devices: Device[],
  p: RollingProposal,
) {
  const votes = await Promise.all(devices.map((d) => d.voter.vote(view, p)));
  const cert = await certifyRollingChange(view, p, votes);
  chain.certificates.push(cert);
  return applyRollingCertificate(view, cert);
}
export async function group(count: number, retainSeats = false) {
  const devices = await Promise.all(
    Array.from({ length: count }, (_, i) => member("Member " + (i + 1))),
  );
  const host = devices[0];
  const chain = await createRollingGenesis(
    randomHex(16),
    host.card,
    host.signer,
    retainSeats,
  );
  let view = await verifyRollingChain(chain);
  for (let i = 1; i < count; i++)
    view = await register(chain, view, devices.slice(0, i), devices[i]);
  return { devices, host, view, chain };
}
