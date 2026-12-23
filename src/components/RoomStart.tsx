import { useEffect, useState, useSyncExternalStore } from "react";
import { useNavigate } from "react-router";
import { Button } from "./button";
import { RoomEntry } from "./RoomEntry";
import { RememberRooms } from "./RememberRooms";
import { PolicyLinks } from "./alerts/ServerNotice";
import { CreateFacts, RoomConnectionChoice, WordsChoice } from "./RoomFacts";
import { loadGroup } from "../lib/openPrivateGroup";
import { localRoomId } from "../lib/roomAddress";
import { isRoomPath, ROOM_PATH } from "../pages/routeTable";
import {
  dismissRetiredSavedRooms,
  RETIRED_SAVED_ROOMS,
  retiredSavedRooms,
} from "../lib/retiredRooms";
import type { RoomCreation } from "../lib/roomCreation";

export function RoomStart() {
  return (
    <div className='room-start'>
      <RetiredSavedRooms />
      <section
        className='room-start-create'
        aria-labelledby='room-start-heading'
      >
        <h1 id='room-start-heading'>Start a private room</h1>
        <CreateRoomForm />
      </section>
      {typeof window !== "undefined" && localRoomId(window.location.hash) && (
        <p role='status'>
          This address identifies a room in its original tab. To join, use the
          invitation link or the host’s room words and PIN.
        </p>
      )}
      <section className='room-start-join' aria-labelledby='room-join-heading'>
        <h2 id='room-join-heading'>Join with words and PIN</h2>
        <RoomEntry manualEntry />
      </section>
      <p className='room-start-terms' id='room-start-terms'>
        By creating or joining a room, you agree to the <PolicyLinks />.
      </p>
      <RememberRooms />
    </div>
  );
}

const storage = () => window.localStorage;
const onSavedRooms = (listener: () => void) => {
  window.addEventListener(RETIRED_SAVED_ROOMS, listener);
  return () => window.removeEventListener(RETIRED_SAVED_ROOMS, listener);
};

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
      className='my-4 border-2 border-zinc-950 bg-white p-4 dark:border-zinc-200 dark:bg-black'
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

function CreateRoomForm() {
  const [creation, setCreation] = useState<RoomCreation>();
  const [error, setError] = useState("");
  const [words, setWords] = useState(true);
  useEffect(() => {
    let active = true;
    // The room this opens is the chunk that knows the servers.
    void loadGroup()
      .then(({ prepareRoomCreation }) => prepareRoomCreation())
      .then(
        (value) => {
          if (active) setCreation(value);
        },
        () => {
          if (active) setError("Couldn’t load. Check your connection.");
        },
      );
    return () => {
      active = false;
    };
  }, []);
  const navigate = useNavigate();
  const create = () => {
    if (!creation) return;
    creation.open(words);
    if (!isRoomPath(location.pathname) || location.hash)
      void navigate(ROOM_PATH);
  };
  return (
    <div className='room-create-form'>
      <WordsChoice
        checked={words}
        change={setWords}
        chosenServers={!!creation?.service}
      />
      <details className='room-start-privacy'>
        <summary>Connection privacy</summary>
        {creation && (
          <CreateFacts
            service={creation.service}
            hosts={creation.hosts}
            lookupName={creation.lookupName}
          />
        )}
      </details>
      <RoomConnectionChoice consentOnly />
      {error && (
        <p
          role='alert'
          className='text-sm font-semibold text-red-700 dark:text-red-300'
        >
          {error}
        </p>
      )}

      <Button
        type='button'
        color='orange'
        disabled={!creation}
        aria-describedby='room-start-terms'
        onClick={create}
      >
        Create room
      </Button>
    </div>
  );
}
