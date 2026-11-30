import profiles from "../../vendor/blind-rendezvous/profiles.json";

import {
  BLIND_CHAT_PATH,
  COMPACT_INVITE_PREFIX as prefix,
} from "./blindChatRoute";

export type BlindChatInvite = {
  origins: [string, string];
  windowMs: number;
  secret: Uint8Array;
};
export function blindChatMBPerMinute(invite: BlindChatInvite): number {
  return Math.round(
    (invite.origins.length * profiles.compact.scanBytesPerStore * 60000) /
      invite.windowMs /
      1e6,
  );
}

function storeOrigin(input: string): string {
  const url = new URL(input.trim());
  if (
    url.protocol !== "https:" ||
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash
  )
    throw Error("Enter an HTTPS store address without a path or credentials.");
  return url.origin;
}
export function blindStoreOrigins(a: string, b: string): [string, string] {
  const origins: [string, string] = [storeOrigin(a), storeOrigin(b)];
  if (origins[0] === origins[1])
    throw Error("Choose two different store addresses.");
  return origins;
}
export function makeBlindInvite(
  a: string,
  b: string,
  windowMs: number,
  secret: Uint8Array,
): BlindChatInvite {
  const origins = blindStoreOrigins(a, b);
  if (!profiles.compact.windows.includes(windowMs) || secret.length !== 32)
    throw Error("Unsupported invitation.");
  return { origins, windowMs, secret };
}
export function blindInviteLink(invite: BlindChatInvite, site: string) {
  const fields = new URLSearchParams({
    a: invite.origins[0],
    b: invite.origins[1],
    w: String(invite.windowMs),
    k: btoa(String.fromCharCode(...invite.secret))
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=+$/u, ""),
  });
  return new URL(BLIND_CHAT_PATH + prefix + fields, site).href;
}
export function readBlindInvite(hash: string): BlindChatInvite {
  if (!hash.startsWith(prefix) || hash.length > 1800)
    throw Error("Incomplete blind chat invitation.");
  const values = new URLSearchParams(hash.slice(prefix.length));
  const key = values.get("k") ?? "";
  if (values.size !== 4 || !/^[A-Za-z0-9_-]{43}$/u.test(key))
    throw Error("Incomplete blind chat invitation.");
  const bytes = Uint8Array.from(
    atob(key.replaceAll("-", "+").replaceAll("_", "/") + "="),
    (value) => value.charCodeAt(0),
  );
  return makeBlindInvite(
    values.get("a") ?? "",
    values.get("b") ?? "",
    Number(values.get("w")),
    bytes,
  );
}
