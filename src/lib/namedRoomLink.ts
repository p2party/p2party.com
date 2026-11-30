import { INVITE_ORIGIN } from "./inviteOrigin";

export const namedRoomLink = (canonicalName: string) =>
  new URL("/rooms/#name=" + encodeURIComponent(canonicalName), INVITE_ORIGIN)
    .href;

/** Only the public name is prefilled. Never accept a PIN in an address. */
export function nameFromRoomLink(hash: string): string {
  if (!hash.startsWith("#name=") || hash.length > 550 || hash.includes("&"))
    return "";
  try {
    const name = decodeURIComponent(hash.slice(6));
    return /^[\p{L}\p{N}]+-[\p{L}\p{N}]+$/u.test(name) && [...name].length <= 40
      ? name.replace("-", " ")
      : "";
  } catch {
    return "";
  }
}
