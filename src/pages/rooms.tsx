"use client";

import { useState, useEffect } from "react";

import { Button } from "../components/button";
import { useRoom } from "../hooks/useRoom";
import { useInvitedRoomName } from "../hooks/useInvitedRoomName";
import RoomListItem from "../components/RoomItem";
import { RoomEntry } from "../components/RoomEntry";
import RoomSetupAlert from "../components/RoomSetupAlert";
import { scheduleLikelyRoutes } from "../lib/routePrefetch";
import { writeSavedRoomCount } from "../lib/savedRoomCount";

import { savedRoomListEntry } from "../protocol/localRoomAddress";

const RoomsPage = () => {
  const invitedName = useInvitedRoomName();
  const { getAllPastRooms } = useRoom({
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
          if (saved.length) scheduleLikelyRoutes("/rooms");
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

  return (
    <div className='relative flex min-h-0 flex-1 flex-col overflow-y-auto scroll-smooth'>
      <div className='mx-auto w-full max-w-3xl px-5 pb-10 sm:px-8'>
        <header className='flex flex-wrap items-center justify-between gap-3 pt-6 pb-2 sm:pt-10'>
          <h1 className='site-title'>
            {invitedName ? "Join " + invitedName : "Your rooms"}
          </h1>
          {!invitedName && (
            <Button outline onClick={() => setRoomSetupOpen(true)}>
              Create a room
            </Button>
          )}
        </header>
        {!invitedName && rooms && rooms.length > 0 && (
          <ul
            aria-label='Saved rooms on this device'
            className='my-4 space-y-2'
          >
            {rooms.map((room) => (
              <RoomListItem key={room.roomId} {...room} />
            ))}
          </ul>
        )}
        <RoomEntry key={invitedName} invitedName={invitedName} />
      </div>
      <RoomSetupAlert isOpen={roomSetupOpen} setIsOpen={setRoomSetupOpen} />
    </div>
  );
};

export default RoomsPage;
