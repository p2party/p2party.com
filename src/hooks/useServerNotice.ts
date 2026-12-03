import { useEffect, useState, useSyncExternalStore } from "react";
import { useLocalStorage } from "usehooks-ts";
import { useHydrated } from "./useHydrated";

import {
  acceptServerTerms,
  DEFAULT_SIGNALING_URL,
  hasServerConsent,
  invitationConsent,
  invitationDigest,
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

export function useInvitationConsent(binding?: string, anchor?: string) {
  const [checked, setChecked] = useState<{
    binding: string;
    digest?: string;
  }>();
  useEffect(() => {
    if (!binding) return;
    let active = true;
    void invitationDigest(binding).then(
      (digest) => {
        if (active) setChecked({ binding, digest });
      },
      () => {
        if (active) setChecked({ binding });
      },
    );
    return () => {
      active = false;
    };
  }, [binding]);
  const digest =
    binding && checked?.binding === binding ? checked.digest : undefined;
  const status = useSyncExternalStore(
    subscribe,
    () => (binding ? invitationConsent(digest, anchor) : "new room"),
    () => "new room",
  );
  return {
    digest,
    status,
    checking: Boolean(binding && binding !== checked?.binding),
  };
}

export function useServerNotice(serverUrl: string) {
  return useServerNotices([serverUrl]);
}

export function useServerNotices(servers: readonly string[]) {
  const acknowledged = useSyncExternalStore(
    subscribe,
    () => servers.every(hasServerConsent),
    () => servers.length === 0,
  );
  return {
    acknowledged,
    acknowledge: () => {
      for (const server of servers)
        if (!hasServerConsent(server)) acceptServerTerms(server);
    },
  };
}
