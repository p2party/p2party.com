import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const digest = (text: string) =>
  createHash("sha512").update(text).digest("hex").slice(0, 20);

export const artwork = readFileSync(
  new URL("../public/logo-cat.svg", import.meta.url),
  "utf8",
);
const tightView = "210 45 591 837";
export const tightArtwork = artwork.replace(
  'viewBox="0 0 1024 1024"',
  'viewBox="' + tightView + '"',
);
export const logoFilename = "cat-" + digest(artwork) + ".svg";
export const logoUrl = "/wallet/assets/" + logoFilename;

// The favicon is the logo on the orange of the native app icon, so a tab still
// reads on a light strip, where the bare cat is mostly white. It is drawn from
// the same artwork and crop as the logo and cannot drift from it.
const artworkRoot =
  '<svg xmlns="http://www.w3.org/2000/svg" xml:space="preserve" viewBox="0 0 1024 1024">';
if (!artwork.startsWith(artworkRoot))
  throw new Error(
    "public/logo-cat.svg no longer opens with the root element the favicon is drawn from.",
  );
export const faviconArtwork =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">' +
  '<rect width="1024" height="1024" rx="224" fill="#e76f20"/>' +
  artwork.replace(
    artworkRoot,
    '<svg x="194" y="62" width="636" height="900" viewBox="' + tightView + '">',
  ) +
  "</svg>";
export const faviconFilename = "favicon-" + digest(faviconArtwork) + ".svg";
export const faviconUrl = "/wallet/assets/" + faviconFilename;
