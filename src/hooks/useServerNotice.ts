import { useSyncExternalStore } from "react";
import { useLocalStorage } from "usehooks-ts";
import { useHydrated } from "./useHydrated";

import {
  acceptServerTerms,
  DEFAULT_SIGNALING_URL,
  hasServerConsent,
  SERVER_NOTICE_KEY,
  SIGNALING_SERVER_KEY,
} from "../lib/serverNotice";

/** An invitation and the connection it opens must show the same server. */
export function useConfiguredSignalingServer() {
  const [stored, set] = useLocalStorage(
    SIGNALING_SERVER_KEY,
    DEFAULT_SIGNALING_URL,
  );
  return [useHydrated() ? stored : DEFAULT_SIGNALING_URL, set] as const;
}

function subscribe(listener: () => void) {
  window.addEventListener(SERVER_NOTICE_KEY, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(SERVER_NOTICE_KEY, listener);
    window.removeEventListener("storage", listener);
  };
}

export function useServerNotice(serverUrl: string) {
  const acknowledged = useSyncExternalStore(
    subscribe,
    () => hasServerConsent(serverUrl),
    () => false,
  );
  return { acknowledged, acknowledge: () => acceptServerTerms(serverUrl) };
}
