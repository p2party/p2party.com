import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Button } from "./button";
import { RoomEntry } from "./RoomEntry";
import { RoomJoinAction } from "./alerts/ServerNotice";
import { CreateFacts, RoomConnectionChoice, WordsChoice } from "./RoomFacts";
import { loadGroup } from "../lib/openPrivateGroup";
import { ROOM_PATH } from "../lib/roomRoutes";
import type { RoomCreation } from "../lib/roomCreation";

export function RoomStart() {
  const [join, setJoin] = useState(false);
  return (
    <section className='room-start' aria-labelledby='room-start-heading'>
      <h1 className='site-title' id='room-start-heading'>
        Rooms
      </h1>
      <div
        className='room-start-options'
        role='group'
        aria-label='Room options'
      >
        <button
          type='button'
          aria-pressed={!join}
          onClick={() => setJoin(false)}
        >
          Create a room
        </button>
        <button type='button' aria-pressed={join} onClick={() => setJoin(true)}>
          Join a room
        </button>
      </div>
      {join ? <RoomEntry /> : <CreateRoomForm />}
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
      <RoomJoinAction action='Create room'>
        <Button
          type='button'
          color='orange'
          disabled={!creation}
          onClick={create}
        >
          Create room
        </Button>
      </RoomJoinAction>
    </div>
  );
}
