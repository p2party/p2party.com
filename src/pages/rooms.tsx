"use client";

import { useState, useEffect } from "react";

import { useLocation, useNavigate } from "react-router";
import { Button } from "../components/button";
import { useRoom } from "../hooks/useRoom";
import { useInvitedRoomName } from "../hooks/useInvitedRoomName";
import CatAvatar from "../components/avatars/cat";
import RoomListItem from "../components/RoomItem";
import { RoomEntry } from "../components/RoomEntry";
import RoomSetupAlert from "../components/RoomSetupAlert";
import IdentityBackupAlert from "../components/alerts/IdentityBackupAlert";
import RestoreIdentityAlert from "../components/alerts/RestoreIdentityAlert";
import { writeSavedRoomCount } from "../lib/savedRoomCount";

import { savedRoomListEntry } from "../protocol/localRoomAddress";
import { ROOM_RELOAD_MINUTES } from "../protocol/roomReload";

const RoomsPage = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const invitedName = useInvitedRoomName();
  const { getAllPastRooms, identityBackupIsAvailable } = useRoom({
    subscribeToMessages: false,
  });

  // `null` is "we have not looked yet", which is a different thing from "there
  // are none". Starting at [] rendered the empty state for a frame on every
  // visit, so a returning user's first impression of their own room list was
  // the words "no saved rooms".
  const [rooms, setRooms] = useState<
    ReturnType<typeof savedRoomListEntry>[] | null
  >(null);
  const [roomSetupOpen, setRoomSetupOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;

    void getAllPastRooms()
      .then((saved) => {
        // What the landing page shows as "Your Rooms (n)".
        if (!cancelled) {
          writeSavedRoomCount(saved.length);
          setRooms(
            saved
              .map(savedRoomListEntry)
              .sort((a, b) => b.updatedAt - a.updatedAt),
          );
        }
      })
      .catch(() => {
        if (!cancelled) setRooms([]);
      });

    return () => {
      cancelled = true;
    };
  }, [getAllPastRooms]);

  useEffect(() => {
    document.title = invitedName
      ? "Room invitation · p2party"
      : rooms === null
        ? "Your rooms · p2party"
        : `${String(rooms.length)} saved room${rooms.length === 1 ? "" : "s"} · p2party`;
  }, [invitedName, rooms]);

  function closeIdentity(open: React.SetStateAction<boolean>) {
    if (!open)
      void navigate(
        { pathname: location.pathname, search: location.search },
        { replace: true },
      );
  }
  return (
    <div className='relative flex min-h-0 flex-1 flex-col overflow-y-auto scroll-smooth'>
      <div className='pointer-events-none fixed inset-0 z-0 flex items-center justify-center lg:ml-64'>
        <CatAvatar className='w-full max-w-3xl opacity-[0.12] md:w-4/5 lg:w-3/4 dark:opacity-[0.20]' />
      </div>

      <div className='relative z-10 mx-auto w-full max-w-3xl px-5 pb-28 sm:px-8'>
        <header className='pt-8 pb-6 sm:pt-12'>
          <h1 className='site-title'>
            {invitedName ? "Join " + invitedName : "Your rooms"}
          </h1>
          {!invitedName && (
            <p className='mt-3 text-base leading-relaxed text-zinc-600 dark:text-zinc-300'>
              This browser remembers the rooms you join. Refresh the same tab
              within {ROOM_RELOAD_MINUTES} minutes of activity to reconnect. On
              another device, use your room name and PIN.
            </p>
          )}
        </header>

        <RoomEntry key={invitedName} invitedName={invitedName} />
        {!invitedName && rooms === null && (
          <ul aria-hidden className='space-y-2'>
            {[0, 1, 2].map((row) => (
              <li
                key={row}
                className='h-[4.5rem] animate-pulse border-2 border-zinc-200 bg-zinc-100 dark:border-zinc-800 dark:bg-zinc-900'
              />
            ))}
          </ul>
        )}

        {!invitedName && rooms !== null && rooms.length === 0 && (
          <div className='shadow-brutal-sm border-2 border-zinc-950 bg-white dark:border-zinc-200 dark:bg-zinc-950'>
            <div className='p-5 sm:p-8'>
              <h2 className='text-2xl font-extrabold tracking-tight'>
                No saved rooms yet
              </h2>
              <p className='mt-2 max-w-prose text-base leading-relaxed text-zinc-600 dark:text-zinc-300'>
                Enter the name and PIN words a friend gave you, or create your
                own room. You can chat and send files without a wallet.
              </p>
              <Button
                onClick={() => setRoomSetupOpen(true)}
                color='orange'
                className='shadow-brutal-sm mt-6 cursor-pointer rounded-none border-2 border-zinc-950 px-6 py-2.5 font-semibold whitespace-nowrap transition-transform duration-150 hover:-translate-x-0.5 hover:-translate-y-0.5 active:translate-x-0 active:translate-y-0 motion-reduce:transition-none dark:border-zinc-200'
              >
                Create a room
              </Button>
            </div>
          </div>
        )}

        {!invitedName && rooms !== null && rooms.length > 0 && (
          <ul className='space-y-2'>
            {rooms.map((room) => (
              <RoomListItem key={room.roomId} {...room} />
            ))}
          </ul>
        )}
      </div>

      {/* Hidden when the empty state already offers the same action, so the
          page never shows two Create a room buttons at once. */}
      {!invitedName && rooms !== null && rooms.length > 0 && (
        <div className='fixed right-4 bottom-4 left-4 z-20 flex justify-center lg:left-auto lg:justify-end'>
          <Button
            onClick={() => setRoomSetupOpen(true)}
            color='orange'
            className='shadow-brutal-sm w-full max-w-xs cursor-pointer rounded-none border-2 border-zinc-950 px-6 py-2.5 text-lg font-semibold transition-transform duration-150 hover:-translate-x-0.5 hover:-translate-y-0.5 active:translate-x-0 active:translate-y-0 motion-reduce:transition-none lg:w-auto dark:border-zinc-200'
          >
            Create a room
          </Button>
        </div>
      )}

      <RoomSetupAlert isOpen={roomSetupOpen} setIsOpen={setRoomSetupOpen} />
      {identityBackupIsAvailable() &&
        (location.hash === "#chat-identity" ||
          location.hash === "#restore-room-identity") &&
        (location.hash === "#chat-identity" ? (
          <IdentityBackupAlert
            isOpen
            setIsOpen={closeIdentity}
            onRestore={() =>
              void navigate(
                { hash: "#restore-room-identity", search: location.search },
                { replace: true },
              )
            }
          />
        ) : (
          <RestoreIdentityAlert isOpen setIsOpen={closeIdentity} />
        ))}
    </div>
  );
};

export default RoomsPage;
