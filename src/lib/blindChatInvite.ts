export const blindChatWindows = [1000, 500, 200] as const;
export type BlindChatWindow = (typeof blindChatWindows)[number];
export type BlindChatInvite = {
  origins: [string, string];
  windowMs: BlindChatWindow;
  secret: Uint8Array;
};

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
): BlindChatInvite {
  const origins: [string, string] = [storeOrigin(a), storeOrigin(b)];
  if (origins[0] === origins[1])
    throw Error("Choose two different store addresses.");
  const cadence = blindChatWindows.find((value) => value === windowMs);
  if (!cadence || secret.length !== 32) throw Error("Unsupported invitation.");
  return { origins, windowMs: cadence, secret };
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
  return new URL("/session-lab/#blind-v1&" + fields, site).href;
}
export function readBlindInvite(hash: string): BlindChatInvite {
  if (!hash.startsWith("#blind-v1&") || hash.length > 1800)
    throw Error("Incomplete blind chat invitation.");
  const values = new URLSearchParams(hash.slice("#blind-v1&".length));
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
