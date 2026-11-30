import profiles from "../../vendor/blind-rendezvous/profiles.json";

export type BlindChatProfile = keyof typeof profiles;
export const blindChatWindows = [1000, 500, 200, 145] as const;
export type BlindChatWindow = (typeof blindChatWindows)[number];
export type BlindChatInvite = {
  origins: [string, string];
  windowMs: BlindChatWindow;
  secret: Uint8Array;
  profile: BlindChatProfile;
};
const prefixes = { compact: "#blind-v2&", full: "#blind-v1&" } as const;
export const isBlindInvite = (hash: string) =>
  Object.values(prefixes).some((prefix) => hash.startsWith(prefix));
export function blindChatMBPerMinute(invite: BlindChatInvite): number {
  return Math.round(
    (invite.origins.length *
      profiles[invite.profile].scanBytesPerStore *
      60000) /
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
export function makeBlindInvite(
  a: string,
  b: string,
  windowMs: number,
  secret: Uint8Array,
  profile: BlindChatProfile = "compact",
): BlindChatInvite {
  const origins: [string, string] = [storeOrigin(a), storeOrigin(b)];
  if (origins[0] === origins[1])
    throw Error("Choose two different store addresses.");
  const cadence = blindChatWindows.find((value) => value === windowMs);
  if (!cadence || (profile === "full" && cadence < 200) || secret.length !== 32)
    throw Error("Unsupported invitation.");
  return { origins, windowMs: cadence, secret, profile };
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
  return new URL("/session-lab/" + prefixes[invite.profile] + fields, site)
    .href;
}
export function readBlindInvite(hash: string): BlindChatInvite {
  const profile = (Object.keys(prefixes) as BlindChatProfile[]).find((key) =>
    hash.startsWith(prefixes[key]),
  );
  if (!profile || hash.length > 1800)
    throw Error("Incomplete blind chat invitation.");
  const values = new URLSearchParams(hash.slice(prefixes[profile].length));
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
    profile,
  );
}
