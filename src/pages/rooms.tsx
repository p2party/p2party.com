"use client";

import { useEffect, useSyncExternalStore } from "react";

import { Button } from "../components/button";
import { ROOM_PATH } from "../lib/roomRoutes";
import { RoomEntry } from "../components/RoomEntry";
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

const RoomsPage = () => {
  useEffect(() => {
    document.title = "Your rooms · p2party";
  }, []);

  return (
    <div className='relative flex min-h-0 flex-1 flex-col overflow-y-auto scroll-smooth'>
      <div className='mx-auto w-full max-w-3xl px-5 pb-10 sm:px-8'>
        <header className='flex flex-wrap items-center justify-between gap-3 pt-6 pb-2 sm:pt-10'>
          <h1 className='site-title'>Your rooms</h1>
          <Button outline href={ROOM_PATH}>
            Create a room
          </Button>
        </header>
        <RetiredSavedRooms />
        <RoomEntry />
      </div>
    </div>
  );
};

export default RoomsPage;
