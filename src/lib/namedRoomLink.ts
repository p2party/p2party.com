import { INVITE_ORIGIN } from "./inviteOrigin";

export const namedRoomLink = (canonicalName: string) =>
  new URL("/rooms/#name=" + encodeURIComponent(canonicalName), INVITE_ORIGIN)
    .href;

/** The link carries the public name. The four PIN words travel in the message body. */
export function namedRoomInvitation(name: string, words: string): string {
  return `Join me at ${namedRoomLink(name)}\nRoom: ${name.replace("-", " ")}\nPIN: ${words}`;
}

export function readCopiedRoomInvitation(text: string) {
  if (text.length > 1024) return;
  const match =
    /^Join me at (\S+)\r?\nRoom: ([^\r\n]+)\r?\nPIN: ([a-z]+(?: [a-z]+){3})$/u.exec(
      text.trim(),
    );
  if (!match) return;
  const [, link, name, words] = match;
  let url: URL;
  try {
    url = new URL(link);
  } catch {
    return;
  }
  if (
    nameFromRoomLink(url.hash) !== name ||
    url.href !== namedRoomLink(name.replace(" ", "-"))
  )
    return;
  return { name, words };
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
