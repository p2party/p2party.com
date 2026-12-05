"use client";

import { useState, useEffect } from "react";

import { Avatar } from "../components/avatar";
import { Button } from "../components/button";
import { Link } from "../components/link";
import { usePeerRoomShown } from "../lib/peerRoom";
import { ROOM_PATH } from "../lib/roomRoutes";
import { RoomEntry } from "../components/RoomEntry";
import RoomSetupAlert from "../components/RoomSetupAlert";

/** The room open in this tab: its mark, its name and how it is doing. */
function OpenRoom({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <li>
      <Link
        href={ROOM_PATH}
        className='shadow-brutal-sm block border-2 border-zinc-950 bg-white p-3 transition-transform duration-150 hover:-translate-x-0.5 hover:-translate-y-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-orange-500 active:translate-x-0 active:translate-y-0 motion-reduce:transition-none dark:border-zinc-200 dark:bg-zinc-950'
      >
        <div className='flex items-center gap-3'>
          <Avatar initials='YR' className='size-9 shrink-0' />
          <div className='min-w-0 flex-1'>
            <span className='block truncate font-mono text-sm font-bold text-zinc-950 dark:text-white'>
              {title}
            </span>
            <p className='truncate text-sm text-zinc-600 dark:text-zinc-300'>
              {subtitle}
            </p>
          </div>
        </div>
      </Link>
    </li>
  );
}

const RoomsPage = () => {
  const [roomSetupOpen, setRoomSetupOpen] = useState(false);
  const open = usePeerRoomShown();

  useEffect(() => {
    document.title = "Your rooms · p2party";
  }, []);

  return (
    <div className='relative flex min-h-0 flex-1 flex-col overflow-y-auto scroll-smooth'>
      <div className='mx-auto w-full max-w-3xl px-5 pb-10 sm:px-8'>
        <header className='flex flex-wrap items-center justify-between gap-3 pt-6 pb-2 sm:pt-10'>
          <h1 className='site-title'>Your rooms</h1>
          <Button outline onClick={() => setRoomSetupOpen(true)}>
            Create a room
          </Button>
        </header>
        {open && (
          // A room kept by its members lives in this tab: while it is open,
          // this is the way back to it.
          <ul aria-label='Open in this tab' className='my-4 space-y-2'>
            <OpenRoom
              title={open.view.name ?? "Your room"}
              subtitle={open.view.status?.text ?? "Open in this tab"}
            />
          </ul>
        )}
        <RoomEntry />
      </div>
      <RoomSetupAlert isOpen={roomSetupOpen} setIsOpen={setRoomSetupOpen} />
    </div>
  );
};

export default RoomsPage;
