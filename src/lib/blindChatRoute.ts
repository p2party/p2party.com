export const BLIND_CHAT_PATH = "/blind-chat/";
export const BLIND_DEMO_PATH = "/blind-chat/demo/";
export const HOSTED_INVITE_PREFIX = "#blind-v5&";
export const COMPACT_INVITE_PREFIX = "#blind-v4&";
export const isRetiredBlindInvite = (hash: string) =>
  /^#blind-v[1-3]&/u.test(hash);

export const isBlindInvite = (hash: string) =>
  hash.startsWith(HOSTED_INVITE_PREFIX) ||
  hash.startsWith(COMPACT_INVITE_PREFIX) ||
  isRetiredBlindInvite(hash);

/** Existing private links carry the capability only in the fragment. */
export function legacyBlindChatPath(
  pathname: string,
  hash: string,
): string | undefined {
  if (!/^\/session-lab\/?$/u.test(pathname)) return;
  if (isBlindInvite(hash)) return BLIND_CHAT_PATH + hash;
  if (hash === "#blind-chat") return BLIND_CHAT_PATH;
  if (hash === "#blind-rendezvous") return BLIND_DEMO_PATH;
}
