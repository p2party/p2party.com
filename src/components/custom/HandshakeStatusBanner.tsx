import { useEffect, useState } from "react";

import { Badge } from "../badge";
import { Button } from "../button";

import { useConnectDialog } from "../../hooks/useConnectDialog";
import { forgetRoomPin } from "../../protocol/roomAccess";
import { handshakeRetry } from "../../protocol/handshakeFailures";
import { connectionProblemWords } from "../../lib/inviteProblems";
import type { RelayProblem } from "../../lib/connectionTimeline";

import type { PeerHandshakeStatus } from "../../protocol/v4";

const countdown = (msRemaining: number): string => {
  const total = Math.max(0, Math.ceil(msRemaining / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${String(minutes)}:${String(seconds).padStart(2, "0")}`;
};

const describe = (
  failure: PeerHandshakeStatus,
  now: number,
): { text: string; detail: string } => {
  switch (failure.reason) {
    case "pin-mismatch":
      return {
        text: "PIN did not match",
        detail:
          "The room PIN you entered does not match the one this room was created with. Try again with the right one.",
      };
    case "pin-throttled": {
      const remaining = (failure.retryAfter ?? 0) - now;
      return {
        text:
          remaining > 0
            ? `Too many PIN attempts — try again in ${countdown(remaining)}`
            : "Too many PIN attempts — you can try again now",
        detail: "Wrong PINs are limited to make guessing slow.",
      };
    }
    case "policy":
      return {
        text: "Room settings do not match",
        detail:
          "You and this member opened different invitations. Both of you need the same link.",
      };
    case "transport-exhausted":
      return {
        text: "Direct connection failed",
        detail: connectionProblemWords.direct,
      };
    default:
      return {
        text: "Could not reach this peer securely",
        detail:
          "The connection closed before it could be checked. Keep both tabs open and reconnect.",
      };
  }
};

/**
 * connect() resolves at signaling, long before any peer edge is
 * authenticated, so a failed handshake used to look exactly like an empty
 * room. This surfaces the library's per-peer handshake state: what failed,
 * when a throttled PIN can be retried — and, for the failures the user can
 * actually do something about, the way back to the join dialog.
 */
const HandshakeStatusBanner = ({
  failure,
  room,
  reconnect,
  restart,
  relayProblem,
}: (
  | {
      failure: PeerHandshakeStatus;
      relayProblem?: undefined;
    }
  | {
      failure?: undefined;
      relayProblem: RelayProblem;
    }
) & {
  room: string;
  reconnect: () => Promise<void>;
  /** Reconnect the whole room, offered where retrying one peer would not help. */
  restart?: () => Promise<void>;
}) => {
  const { open: openConnectDialog } = useConnectDialog(room);
  const [now, setNow] = useState(() => Date.now());
  const [restarting, setRestarting] = useState(false);
  const [restartError, setRestartError] = useState("");
  const retry = failure
    ? handshakeRetry(failure, now)
    : { offered: false, waitUntil: undefined };
  const waiting = retry.waitUntil !== undefined;

  // Only run a timer while a countdown is actually on screen; it is what
  // re-enables the retry the moment the throttle expires.
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [waiting]);

  const { text, detail } = relayProblem
    ? {
        text:
          relayProblem === "relay-busy" ? "Relay is busy" : "Connection failed",
        detail: connectionProblemWords[relayProblem],
      }
    : describe(failure, now);

  const tryAgain =
    relayProblem === "relay-busy" || failure?.reason === "transport-exhausted";
  const canRestart =
    !!restart &&
    !tryAgain &&
    !retry.offered &&
    failure?.reason !== "policy" &&
    failure?.reason !== "pin-mismatch";
  const run = async (action: () => Promise<void>) => {
    setRestarting(true);
    setRestartError("");
    try {
      await action();
    } catch (error) {
      setRestartError(
        error instanceof Error ? error.message : "Could not reconnect.",
      );
    } finally {
      setRestarting(false);
    }
  };

  // The held PIN is the one the room just rejected, so a retry that reuses it
  // is not a retry. Dropping it forces the dialog to ask for a new one; the
  // room policy stays, which is what keeps the PIN field on screen at all.
  const handleRetry = () => {
    forgetRoomPin(room);
    openConnectDialog();
  };

  return (
    <div className='mx-auto flex w-full max-w-sm flex-col items-center gap-1 px-3 py-2'>
      <Badge
        color='red'
        className='shadow-brutal-sm min-h-11 w-full items-center justify-center rounded-none border-2 border-zinc-950 px-4 py-2 text-center font-mono text-xs font-bold tracking-[0.1em] uppercase dark:border-zinc-200'
        role='status'
      >
        {text}
      </Badge>
      <p className='border-2 border-zinc-950 bg-white px-3 py-1.5 text-center text-xs leading-relaxed text-zinc-700 dark:border-zinc-200 dark:bg-black dark:text-zinc-300'>
        {detail}
      </p>
      {retry.offered && (
        <Button
          type='button'
          onClick={handleRetry}
          disabled={waiting}
          className='mt-1 w-full font-mono text-xs font-bold tracking-[0.1em] uppercase'
        >
          {waiting
            ? `Try again in ${countdown((retry.waitUntil ?? 0) - now)}`
            : "Enter the PIN again"}
        </Button>
      )}
      {tryAgain && (
        <Button
          type='button'
          disabled={restarting}
          onClick={() => void run(reconnect)}
        >
          {restarting ? "Retrying…" : "Try again"}
        </Button>
      )}
      {canRestart && (
        <Button
          type='button'
          disabled={restarting}
          onClick={() => void run(restart)}
        >
          {restarting ? "Reconnecting…" : "Reconnect"}
        </Button>
      )}
      {restartError && <p role='alert'>{restartError}</p>}
    </div>
  );
};

export default HandshakeStatusBanner;
