import sitePolicy from "../src/content/crypto-policy.json" with { type: "json" };
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { prepareNewWallet, restoreWallet } from "@p2party/wallet/core";

// This runs on the operator's machine. Only receivers.json goes to the gateway.
const [directory, vaultId, countText = "16"] = process.argv.slice(2);
const count = Number(countText);
if (
  !directory ||
  !vaultId ||
  !Number.isSafeInteger(count) ||
  count < 1 ||
  count > 64
)
  throw Error(
    "Supply a new private directory, Ansible vault identity, and 1–64 public requests.",
  );
process.umask(0o077);
const dir = resolve(directory);
mkdirSync(dir, { mode: 0o700 });
let stage = await prepareNewWallet(1, sitePolicy.wallet);
const code = stage.getRecoveryCode();
const protectedCode = spawnSync(
  "ansible-vault",
  [
    "encrypt",
    "--vault-id",
    vaultId,
    "--output",
    join(dir, "recovery.vault"),
    "-",
  ],
  { input: code, stdio: ["pipe", "ignore", "pipe"] },
);
if (protectedCode.status !== 0)
  throw Error("Could not save the recovery code to the operator vault.");
const recovered = spawnSync(
  "ansible-vault",
  ["view", "--vault-id", vaultId, join(dir, "recovery.vault")],
  { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
);
if (recovered.status !== 0 || recovered.stdout.trimEnd() !== code)
  throw Error("The encrypted recovery file could not be verified.");
let archive = stage.archive;
let wallet = await stage.confirm(archive, code);
for (let i = 1; i < count; i++) {
  stage = await wallet.prepareReceive(1);
  archive = stage.archive;
  wallet = await stage.confirm(archive, code);
}
writeFileSync(join(dir, "operator-wallet.jwe"), archive, {
  mode: 0o600,
  flag: "wx",
});
wallet.lock();
const restored = await restoreWallet(archive, code, sitePolicy.wallet);
const requests = restored.accounts.map((a) =>
  JSON.parse(restored.paymentRequest(a.commitment, 2)),
);
restored.lock();
if (requests.length !== count)
  throw Error("The operator backup did not restore all recipients.");
writeFileSync(
  join(dir, "receivers.json"),
  JSON.stringify(requests, null, 2) + "\n",
  { mode: 0o600, flag: "wx" },
);
console.log(
  "Restored the encrypted operator backup and exported " +
    count +
    " public testnet receiving requests.",
);
