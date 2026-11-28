import { useCallback } from "react";
import { useLocalStorage } from "usehooks-ts";

import {
  acknowledgedServers,
  isServerAcknowledged,
  SERVER_NOTICE_KEY,
  withServerAcknowledged,
} from "../lib/serverNotice";

/**
 * Whether this browser has been told what `serverUrl` sees, and the way to
 * record that it has. Every hook on the key hears a write, so the room page
 * stops asking the moment the dialog that asked records the answer.
 */
export const useServerNotice = (serverUrl: string) => {
  const [stored, setStored] = useLocalStorage<unknown>(SERVER_NOTICE_KEY, []);
  const acknowledged = isServerAcknowledged(
    acknowledgedServers(stored),
    serverUrl,
  );
  const acknowledge = useCallback(() => {
    setStored((previous: unknown) =>
      withServerAcknowledged(acknowledgedServers(previous), serverUrl),
    );
  }, [serverUrl, setStored]);
  return { acknowledged, acknowledge };
};
