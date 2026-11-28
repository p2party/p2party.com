import { useCallback, useEffect, useRef, useState } from "react";

import {
  advanceRecovery,
  HIDDEN_RECOVERY,
  INITIAL_RECOVERY,
  tryNowRecovery,
  type RecoveryAction,
  type RecoveryInput,
  type RecoveryView,
} from "../lib/signalingRecovery";

const TICK_MS = 500;

interface RecoveryOptions {
  roomUrl: string | undefined;
  /** The visitor has joined this room and has not left or declined it. */
  wanted: boolean;
  connected: boolean;
  establishing: boolean;
  connect: (roomUrl: string) => Promise<void>;
  disconnect: () => Promise<void>;
}

/**
 * Run the room's reconnection clock while it is joined and not connected, and
 * say what the visitor should see. See lib/signalingRecovery for the rules.
 */
export const useSignalingRecovery = ({
  roomUrl,
  wanted,
  connected,
  establishing,
  connect,
  disconnect,
}: RecoveryOptions) => {
  // The latest inputs, for the timer to read. Whether a connection has existed
  // since joining is kept here too: it outlives the down periods the timer
  // runs in, and a new join starts it again.
  const latest = useRef({
    roomUrl,
    wanted,
    connected,
    establishing,
    sdkOwnsRetries: false,
  });
  useEffect(() => {
    const sdkOwnsRetries = !wanted
      ? false
      : connected || latest.current.sdkOwnsRetries;
    latest.current = {
      roomUrl,
      wanted,
      connected,
      establishing,
      sdkOwnsRetries,
    };
  }, [roomUrl, wanted, connected, establishing]);

  const act = useCallback(
    (action: RecoveryAction, url: string) => {
      const start = () => connect(url);
      const attempt = action === "restart" ? disconnect().then(start) : start();
      // A failed attempt is seen as one by the next tick; nothing to report.
      void attempt.catch(() => undefined);
    },
    [connect, disconnect],
  );

  const active = wanted && !connected;
  const [view, setView] = useState<RecoveryView>(HIDDEN_RECOVERY);
  const tryNowRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (!active) return;
    let state = INITIAL_RECOVERY;
    const input = (): RecoveryInput => ({ ...latest.current, now: Date.now() });
    const tick = () => {
      const next = advanceRecovery(state, input());
      state = next.state;
      setView(next.view);
      const url = latest.current.roomUrl;
      if (next.action && url) act(next.action, url);
    };
    tryNowRef.current = () => {
      const url = latest.current.roomUrl;
      if (!url) return;
      const next = tryNowRecovery(state, input());
      state = next.state;
      act(next.action, url);
    };
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, TICK_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
      tryNowRef.current = () => undefined;
      setView(HIDDEN_RECOVERY);
    };
  }, [active, act]);

  const tryNow = useCallback(() => tryNowRef.current(), []);

  return { view: active ? view : HIDDEN_RECOVERY, tryNow };
};
