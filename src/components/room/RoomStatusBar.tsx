import { ArrowLeftStartOnRectangleIcon } from "@heroicons/react/20/solid";

import { Button } from "../button";
import type { ReactNode } from "react";

import type { RoomStatus, RoomStatusTone } from "../../lib/roomStatus";

const DOT: Record<RoomStatusTone, string> = {
  pending: "bg-zinc-400 dark:bg-zinc-500",
  waiting: "bg-orange-500",
  good: "bg-emerald-600 dark:bg-emerald-400",
  bad: "bg-red-600 dark:bg-red-400",
};

/**
 * The room's state in words, announced politely when it changes, and the one
 * control that leaves the room. The state is text: it has no role, no click
 * and no tab stop, so touching it to learn more cannot change anything.
 */
const RoomStatusBar = ({
  status,
  onLeave,
  controls,
  leaving = false,
  children,
}: {
  status: RoomStatus | null;
  onLeave?: () => void;
  controls?: ReactNode;
  /** The room is being told; the button waits for its answer. */
  leaving?: boolean;
  children?: ReactNode;
}) => (
  <header className='room-heading'>
    <div className='room-heading-identity'>
      {children}
      {status && (
        <p
          role='status'
          aria-live='polite'
          className='room-status-bar flex min-w-0 items-center gap-1.5 text-xs text-zinc-600 dark:text-zinc-300'
        >
          <span
            aria-hidden
            className={`size-1.5 shrink-0 ${DOT[status.tone]}`}
          />
          {status.tone === "waiting" ? (
            <>
              <span className='room-waiting-label'>{status.text}</span>
              <span className='room-short-label' aria-hidden='true'>
                Waiting for others
              </span>
            </>
          ) : (
            status.text
          )}
        </p>
      )}
    </div>
    {controls}
    {status && onLeave && (
      <Button
        outline
        onClick={onLeave}
        disabled={leaving}
        aria-label='Leave room'
        title='Leave room and clear local history and the return key'
        className='room-leave cursor-pointer'
      >
        <ArrowLeftStartOnRectangleIcon />
        <span>
          {leaving ? (
            "Leaving…"
          ) : (
            <>
              Leave<span className='room-leave-suffix'> room</span>
            </>
          )}
        </span>
      </Button>
    )}
  </header>
);

export default RoomStatusBar;
