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

export function useInvitationConsent(bindings?: string[], anchor?: string) {
  const [checked, setChecked] = useState<{
    bindings: string[];
    digests: string[];
  }>();
  useEffect(() => {
    if (!bindings) return;
    let active = true;
    void Promise.all(bindings.map(invitationDigest)).then(
      (digests) => {
        if (active) setChecked({ bindings, digests });
      },
      () => {
        if (active) setChecked({ bindings, digests: [] });
      },
    );
    return () => {
      active = false;
    };
  }, [bindings]);
  const digests =
    bindings && checked?.bindings === bindings ? checked.digests : [];
  const readStatus = () =>
    !bindings
      ? "new room"
      : digests.some((d) => invitationConsent(d, anchor) === "accepted")
        ? "accepted"
        : invitationConsent(digests[0], anchor);
  const status = useSyncExternalStore(subscribe, readStatus, () => "new room");
  return {
    digest: digests[0],
    readStatus,
    status,
    checking: Boolean(bindings && bindings !== checked?.bindings),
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
