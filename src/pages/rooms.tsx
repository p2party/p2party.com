"use client";

import { useState, useEffect, useSyncExternalStore } from "react";

import { Avatar } from "../components/avatar";
import { Button } from "../components/button";
import { Link } from "../components/link";
import { usePeerRoomShown } from "../lib/peerRoom";
import { ROOM_PATH } from "../lib/roomRoutes";
import { RoomEntry } from "../components/RoomEntry";
import RoomSetupAlert from "../components/RoomSetupAlert";
import {
  dismissRetiredSavedRooms,
  RETIRED_SAVED_ROOMS,
  retiredSavedRooms,
} from "../lib/retiredRooms";

const storage = () => window.localStorage;
const onSavedRooms = (listener: () => void) => {
  window.addEventListener(RETIRED_SAVED_ROOMS, listener);
  return () => window.removeEventListener(RETIRED_SAVED_ROOMS, listener);
};

/**
 * Rooms this browser saved before they were retired: the app entry removed
 * them (retiredRooms.ts), and this says so once, as their links do.
 */
function RetiredSavedRooms() {
  const held = useSyncExternalStore(
    onSavedRooms,
    () => retiredSavedRooms(storage),
    () => false,
  );
  if (!held) return null;
  return (
    <section
      aria-labelledby='retired-saved-rooms'
      className='shadow-brutal-sm my-4 border-2 border-zinc-950 bg-white p-4 dark:border-zinc-200 dark:bg-zinc-950'
    >
      <h2 id='retired-saved-rooms' className='font-bold'>
        The rooms saved in this browser use an older room format
      </h2>
      <p className='mt-1 text-sm text-zinc-700 dark:text-zinc-300'>
        They can no longer be opened. Ask someone in each room to start a new
        room and invite you.
      </p>
      <Button
        outline
        className='mt-3'
        onClick={() => dismissRetiredSavedRooms(storage)}
      >
        OK
      </Button>
    </section>
  );
}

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
        <RetiredSavedRooms />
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
