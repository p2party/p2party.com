import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Pin the entire installed tree to the reviewed Rooms release. The lockfile
// integrity check covers the archive before extraction.
const expected =
  "3be05100a88e965030cc880ebd6ddefaec4fa21054e75cb13e5339d7906e9e8720a743d361df0c4e33ee15525b83442aa802f9dbcc910f19162b5accac0c1fc3";
const installed = fileURLToPath(
  new URL("../node_modules/@p2party/rooms/lib/", import.meta.url),
);
const digest = (data) => createHash("sha512").update(data).digest("hex");

export function roomsDigest(directory) {
  const files = readdirSync(directory, { withFileTypes: true })
    .map((file) => {
      if (!file.isFile()) throw Error("Unexpected entry in Rooms library.");
      return file.name;
    })
    .sort()
    .map((name) => [name, digest(readFileSync(join(directory, name)))]);
  return digest(JSON.stringify(files));
}

export function verifyRooms(directory = installed) {
  if (roomsDigest(directory) !== expected)
    throw Error("Installed Rooms differs from the reviewed build. Run npm ci.");
}
