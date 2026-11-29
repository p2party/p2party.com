import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export const artwork = readFileSync(
  new URL("../public/logo-cat.svg", import.meta.url),
  "utf8",
);
export const tightArtwork = artwork.replace(
  'viewBox="0 0 1024 1024"',
  'viewBox="210 45 591 837"',
);
export const logoFilename =
  "cat-" +
  createHash("sha256").update(artwork).digest("hex").slice(0, 20) +
  ".svg";
export const logoUrl = "/wallet/assets/" + logoFilename;
