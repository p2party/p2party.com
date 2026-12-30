// Temporary bridge until the Rooms changes have a published npm release.
// Keep npm's exact upstream version, lock integrity and release checks.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { verifyRooms } from "./roomsIntegrity.mjs";

const root = new URL("../", import.meta.url);
const rooms = JSON.parse(
  readFileSync(
    new URL("node_modules/@p2party/rooms/package.json", root),
    "utf8",
  ),
);
if (rooms.version !== "0.1.9")
  throw Error("Review the offline text patch before changing Rooms.");
const apply = (...args) =>
  execFileSync("git", ["apply", ...args, "vendor/rooms-0.1.9-offline.patch"], {
    cwd: root,
    stdio: "pipe",
  });
try {
  apply("--reverse", "--check");
} catch {
  apply();
  apply("--reverse", "--check");
}
verifyRooms();
console.log("Verified patched @p2party/rooms 0.1.9");
