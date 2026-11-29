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
  // The latest inputs, for the timer to read, the connect and disconnect
  // calls included: the clock runs for as long as the room is joined and not
  // connected, and a caller passing new functions must not restart it.
  // Whether a connection has existed since joining is kept here too: it
  // outlives the down periods the timer runs in, and a new join starts it
  // again.
  const latest = useRef({
    roomUrl,
    wanted,
    connected,
    establishing,
    connect,
    disconnect,
    sdkOwnsRetries: false,
    attemptsStarted: 0,
  });
  useEffect(() => {
    const previous = latest.current;
    const sdkOwnsRetries = !wanted
      ? false
      : connected || previous.sdkOwnsRetries;
    latest.current = {
      roomUrl,
      wanted,
      connected,
      establishing,
      connect,
      disconnect,
      sdkOwnsRetries,
      // Every attempt that starts, however quickly it fails.
      attemptsStarted:
        previous.attemptsStarted +
        (establishing && !previous.establishing ? 1 : 0),
    };
  }, [roomUrl, wanted, connected, establishing, connect, disconnect]);

  const active = wanted && !connected;
  const [view, setView] = useState<RecoveryView>(HIDDEN_RECOVERY);
  const tryNowRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (!active) return;
    let state = INITIAL_RECOVERY;
    const input = (): RecoveryInput => ({ ...latest.current, now: Date.now() });
    const act = (action: RecoveryAction, url: string) => {
      const { connect: start, disconnect: stop } = latest.current;
      const attempt =
        action === "restart" ? stop().then(() => start(url)) : start(url);
      // A failed attempt is seen as one by the next tick; nothing to report.
      void attempt.catch(() => undefined);
    };
    const tick = () => {
      const next = advanceRecovery(state, input());
      state = next.state;
      setView((previous) =>
        previous.visible === next.view.visible &&
        previous.secondsToNextAttempt === next.view.secondsToNextAttempt
          ? previous
          : next.view,
      );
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
  }, [active]);

  const tryNow = useCallback(() => tryNowRef.current(), []);

  return { view: active ? view : HIDDEN_RECOVERY, tryNow };
};
