import { useCallback } from "react";
import { useLocalStorage } from "usehooks-ts";
import { useHydrated } from "./useHydrated";

import {
  acknowledgedServers,
  DEFAULT_SIGNALING_URL,
  isServerAcknowledged,
  SERVER_NOTICE_KEY,
  SIGNALING_SERVER_KEY,
  withServerAcknowledged,
} from "../lib/serverNotice";

/** An invitation and the connection it opens must show the same server. */
export function useConfiguredSignalingServer() {
  const [stored, set] = useLocalStorage(
    SIGNALING_SERVER_KEY,
    DEFAULT_SIGNALING_URL,
  );
  return [useHydrated() ? stored : DEFAULT_SIGNALING_URL, set] as const;
}

/**
 * Whether this browser has been told what `serverUrl` sees, and the way to
 * record that it has. Every hook on the key hears a write, so the room page
 * stops asking the moment the dialog that asked records the answer.
 */
export const useServerNotice = (serverUrl: string) => {
  const [stored, setStored] = useLocalStorage<unknown>(SERVER_NOTICE_KEY, []);
  const acknowledged =
    useHydrated() &&
    isServerAcknowledged(acknowledgedServers(stored), serverUrl);
  const acknowledge = useCallback(() => {
    setStored((previous: unknown) =>
      withServerAcknowledged(acknowledgedServers(previous), serverUrl),
    );
  }, [serverUrl, setStored]);
  return { acknowledged, acknowledge };
};
