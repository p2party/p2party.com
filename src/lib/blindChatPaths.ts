import { BLIND_CHAT_PATH, isBlindInvite } from "@p2party/rooms";

/** The local discovery trial, under the blind chat page. */
export const BLIND_DEMO_PATH = "/blind-chat/demo/";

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
