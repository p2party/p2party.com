import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Derived from the separately built SDK tree in docs/deployment.md.
// The upstream npm digest covers only the archive before postinstall.
const expected =
  "abe934ef1fac73bdcd9c35d436b1edd59f5f0d7c3326299bcf0dda2a3f289e08a46a29b48b566590546743e1ef739087fe20eb3cff7d76b7114823d388e5be4e";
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
