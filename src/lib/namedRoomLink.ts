import { INVITE_ORIGIN } from "./inviteOrigin";
import type { SpokenInvite } from "../protocol/namedRoom";

const namePrefix = "#name-v3=";
export const isRetiredNamedRoomLink = (hash: string) =>
  hash.startsWith("#name=") || hash.startsWith("#name-v2=");

export const namedRoomPath = (canonicalName: string) =>
  "/rooms/" + namePrefix + encodeURIComponent(canonicalName);

export const namedRoomLink = (canonicalName: string) =>
  new URL(namedRoomPath(canonicalName), INVITE_ORIGIN).href;

/** Only the private message carries the PIN. */
export function namedRoomInvitation({ name, words }: SpokenInvite): string {
  return `Join me at ${namedRoomLink(name)}\nRoom: ${name.replace("-", " ")}\nPIN: ${words}`;
}

export function readCopiedRoomInvitation(text: string) {
  if (text.length > 1024) return;
  const match =
    /^Join me at (\S+)\r?\nRoom: ([^\r\n]+)\r?\nPIN: ([a-z]+(?: [a-z]+){3})$/u.exec(
      text.trim(),
    );
  let url: URL;
  try {
    url = new URL(match ? match[1] : text.trim());
  } catch {
    return;
  }
  const name = nameFromRoomLink(url.hash);
  if (!name || url.href !== namedRoomLink(name.replace(" ", "-"))) return;
  if (!match) return { name, words: "" };
  const [, , printedName, words] = match;
  if (printedName !== name) return;
  return { name, words };
}

/** Only the public name is prefilled. Never accept a PIN in an address. */
export function nameFromRoomLink(hash: string): string {
  if (!hash.startsWith(namePrefix) || hash.length > 550 || hash.includes("&"))
    return "";
  try {
    const name = decodeURIComponent(hash.slice(namePrefix.length));
    return /^[\p{L}\p{N}]+-[\p{L}\p{N}]+$/u.test(name) && [...name].length <= 40
      ? name.replace("-", " ")
      : "";
  } catch {
    return "";
  }
}
