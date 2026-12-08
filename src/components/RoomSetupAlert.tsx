import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import { useNavigate } from "react-router";
import { Alert, AlertBody, AlertTitle } from "./alert";
import { Button } from "./button";
import { RoomAgreement } from "./alerts/ServerNotice";
import { CreateFacts, RoomConnectionChoice, WordsChoice } from "./RoomFacts";
import { loadGroup } from "../lib/openPrivateGroup";
import { ROOM_PATH } from "../lib/roomRoutes";
import type { RoomCreation } from "../lib/roomCreation";

interface RoomSetupAlertProps {
  isOpen: boolean;
  setIsOpen: Dispatch<SetStateAction<boolean>>;
}
export default function RoomSetupAlert({
  isOpen,
  setIsOpen,
}: RoomSetupAlertProps) {
  if (!isOpen) return null;
  return <OpenRoomSetup setIsOpen={setIsOpen} />;
}

/** One button: a room its members keep, opened on the room page. */
function OpenRoomSetup({ setIsOpen }: Pick<RoomSetupAlertProps, "setIsOpen">) {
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
  const close = () => setIsOpen(false);
  const create = () => {
    if (!creation) return;
    close();
    creation.open(words);
    void navigate(ROOM_PATH);
  };
  return (
    <Alert open onClose={close} size='md'>
      <div className='flex items-center justify-between gap-4'>
        <AlertTitle className='text-left text-xl/6 font-bold sm:text-xl/6'>
          Create a room
        </AlertTitle>
        <Button plain type='button' onClick={close}>
          Cancel
        </Button>
      </div>
      <AlertBody className='space-y-4'>
        {creation && (
          <CreateFacts
            service={creation.service}
            hosts={creation.hosts}
            lookupName={creation.lookupName}
          />
        )}
        <WordsChoice
          checked={words}
          change={setWords}
          chosenServers={!!creation?.service}
        />
        <RoomConnectionChoice consentOnly />
        {error && (
          <p
            role='alert'
            className='text-sm font-semibold text-red-700 dark:text-red-300'
          >
            {error}
          </p>
        )}
        <RoomAgreement action='Create room' />
        <Button
          type='button'
          color='orange'
          disabled={!creation}
          onClick={create}
        >
          Create room
        </Button>
      </AlertBody>
    </Alert>
  );
}
