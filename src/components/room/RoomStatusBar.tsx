import { ArrowLeftStartOnRectangleIcon } from "@heroicons/react/20/solid";

import { Button } from "../button";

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
}: {
  status: RoomStatus;
  onLeave: () => void;
}) => (
  <div className='room-status-bar flex items-center justify-between gap-3 border-b-2 border-zinc-950 px-3 py-1.5 lg:px-0 dark:border-zinc-200'>
    <p
      role='status'
      aria-live='polite'
      className='flex min-w-0 items-center gap-2 font-mono text-xs font-bold tracking-[0.1em] text-zinc-700 uppercase dark:text-zinc-300'
    >
      <span aria-hidden className={`size-2 shrink-0 ${DOT[status.tone]}`} />
      <span className='min-w-0'>{status.text}</span>
    </p>
    <Button
      outline
      onClick={onLeave}
      className='shrink-0 cursor-pointer rounded-none border-2 border-zinc-950 dark:border-zinc-200'
    >
      <ArrowLeftStartOnRectangleIcon />
      Leave room
    </Button>
  </div>
);

export default RoomStatusBar;
