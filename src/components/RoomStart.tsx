import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "./button";
import { RoomEntry } from "./RoomEntry";
import { PolicyLinks } from "./alerts/ServerNotice";
import { CreateFacts, RoomConnectionChoice, WordsChoice } from "./RoomFacts";
import { loadGroup } from "../lib/openPrivateGroup";
import { localRoomId, ROOM_PATH } from "../lib/roomRoutes";
import type { RoomCreation } from "../lib/roomCreation";

export function RoomStart() {
  return (
    <div className='room-start'>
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
    </div>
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
    if (location.pathname !== ROOM_PATH || location.hash)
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
