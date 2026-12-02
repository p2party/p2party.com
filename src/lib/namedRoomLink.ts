import { INVITE_ORIGIN } from "./inviteOrigin";
import type { SpokenInvite } from "../protocol/namedRoom";

export const namedRoomPath = (canonicalName: string) =>
  "/rooms/#name=" + encodeURIComponent(canonicalName);

export const namedRoomLink = (canonicalName: string) =>
  new URL(namedRoomPath(canonicalName), INVITE_ORIGIN).href;

/** Only the private message carries the PIN and its check word. */
export function namedRoomInvitation({
  name,
  words,
  checkWord,
}: SpokenInvite): string {
  return `Join me at ${namedRoomLink(name)}\nRoom: ${name.replace("-", " ")}\nPIN: ${words}\nCheck word: ${checkWord}`;
}

export function readCopiedRoomInvitation(text: string) {
  if (text.length > 1024) return;
  const match =
    /^Join me at (\S+)\r?\nRoom: ([^\r\n]+)\r?\nPIN: ([a-z]+(?: [a-z]+){3})(?:\r?\nCheck word: ([a-z]+))?$/u.exec(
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
  const [, , printedName, words, checkWord] = match;
  if (printedName !== name) return;
  return { name, words: checkWord ? words + " " + checkWord : words };
}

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
