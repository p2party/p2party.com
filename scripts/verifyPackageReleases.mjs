// Match each installed SDK dependency to the digest published with its release.
import { readFileSync } from "node:fs";

const lock = JSON.parse(
  readFileSync(new URL("../package-lock.json", import.meta.url), "utf8"),
);
const direct = lock.packages[""].dependencies;
const seen = new Set();
for (const [path, entry] of Object.entries(lock.packages)) {
  const match = /(?:^|\/)node_modules\/(@p2party\/([a-z-]+))$/u.exec(path);
  if (!match) continue;
  const [, name, short] = match;
  const { version, integrity } = entry;
  if (
    entry.resolved !==
    `https://registry.npmjs.org/${name}/-/${short}-${version}.tgz`
  )
    throw new Error(`Expected the public npm archive for ${name}@${version}`);
  if (seen.has(name) || (direct[name] && direct[name] !== version))
    throw new Error(`Expected one exact version of ${name}`);
  seen.add(name);
  const repo = short === "ledger-client" ? "p2party-server" : "p2party-js";
  const file = `p2party-${short}-${version}.tgz`;
  const url = `https://github.com/p2party/${repo}/releases/download/${short}-v${version}/${file}.sha512`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} returned ${response.status}`);
  const [hex, filename] = (await response.text()).trimEnd().split("  ");
  if (
    filename !== file ||
    !/^[0-9a-f]{128}$/u.test(hex) ||
    integrity !== "sha512-" + Uint8Array.fromHex(hex).toBase64()
  )
    throw new Error(
      `The lockfile differs from the release of ${name}@${version}`,
    );
  console.log(`Verified ${name}@${version}`);
}
for (const name of Object.keys(direct))
  if (name.startsWith("@p2party/") && !seen.has(name))
    throw new Error(`Missing lockfile entry for ${name}`);
