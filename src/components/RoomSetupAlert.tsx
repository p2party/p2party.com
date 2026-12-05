import { openNamedRoom } from "../protocol/namedRoom";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type Dispatch,
  type FormEvent,
  type SetStateAction,
} from "react";
import { useNavigate } from "react-router";
import {
  useConfiguredSignalingServer,
  useServerNotice,
} from "../hooks/useServerNotice";
import sdk from "../protocol/sdk";
import { Alert, AlertBody, AlertTitle } from "./alert";
import { Button } from "./button";
import { Field, Label } from "./fieldset";
import RoomWordInput from "./room/RoomWordInput";
import { RoomAgreement } from "./alerts/ServerNotice";
import { CreateFacts, NamedFacts, RoomConnectionChoice } from "./RoomFacts";
import { loadGroup } from "../lib/openPrivateGroup";
import { ROOM_PATH } from "../lib/privateGroupInviteRoute";
import type { RoomCreation } from "../lib/roomCreation";

interface RoomSetupAlertProps {
  isOpen: boolean;
  setIsOpen: Dispatch<SetStateAction<boolean>>;
  /** The trade-off offered when introductions fail: a words-and-PIN room. */
  words?: boolean;
}
export default function RoomSetupAlert({
  isOpen,
  setIsOpen,
  words = false,
}: RoomSetupAlertProps) {
  if (!isOpen) return null;
  return words ? (
    <WordsRoomSetup setIsOpen={setIsOpen} />
  ) : (
    <OpenRoomSetup setIsOpen={setIsOpen} />
  );
}

function SetupHeader({
  title,
  close,
  disabled = false,
}: {
  title: string;
  close: () => void;
  disabled?: boolean;
}) {
  return (
    <div className='flex items-center justify-between gap-4'>
      <AlertTitle className='text-left text-xl/6 font-bold sm:text-xl/6'>
        {title}
      </AlertTitle>
      <Button plain type='button' onClick={close} disabled={disabled}>
        Cancel
      </Button>
    </div>
  );
}

/** One button: a room its members keep, opened on the room page. */
function OpenRoomSetup({ setIsOpen }: Pick<RoomSetupAlertProps, "setIsOpen">) {
  const [creation, setCreation] = useState<RoomCreation>();
  const [error, setError] = useState("");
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
    creation.open();
    void navigate(ROOM_PATH);
  };
  return (
    <Alert open onClose={close} size='md'>
      <SetupHeader title='Create a room' close={close} />
      <AlertBody className='space-y-4'>
        <CreateFacts
          introducers={creation?.introducers}
          lookupName={creation?.lookupName}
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

/** Words and a PIN: the server sees who joins, in exchange for a room you can say aloud. */
function WordsRoomSetup({ setIsOpen }: Pick<RoomSetupAlertProps, "setIsOpen">) {
  const navigate = useNavigate();
  const id = useId();
  const [server] = useConfiguredSignalingServer();
  const { acknowledged, acknowledge } = useServerNotice(server);
  const [name, setName] = useState(() =>
    sdk.generateNamedRoomName().replace("-", " "),
  );
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const pending = useRef(false);
  const close = () => {
    if (!pending.current) setIsOpen(false);
  };
  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setCreating(true);
    setError("");
    try {
      const path = await openNamedRoom({ create: true, name });
      if (!acknowledged) acknowledge();
      await navigate(path);
      setIsOpen(false);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not create the room.",
      );
    } finally {
      pending.current = false;
      setCreating(false);
    }
  };
  return (
    <Alert open onClose={close} size='md'>
      <SetupHeader
        title='Use words and a PIN'
        close={close}
        disabled={creating}
      />
      <AlertBody>
        <form className='space-y-4' onSubmit={create}>
          <Field>
            <Label htmlFor={id + "-name"}>Two-word room name</Label>
            <RoomWordInput
              id={id + "-name"}
              kind='name'
              value={name}
              disabled={creating}
              onValueChange={(value) => {
                setName(value);
                setError("");
              }}
              placeholder='e.g. Friday Poker'
            />
          </Field>
          <NamedFacts serverUrl={server} />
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
          <Button type='submit' color='orange' disabled={creating}>
            {creating ? "Creating…" : "Create room"}
          </Button>
        </form>
      </AlertBody>
    </Alert>
  );
}
