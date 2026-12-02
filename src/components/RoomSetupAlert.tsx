import { openNamedRoom } from "../protocol/namedRoom";
import {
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
import { Alert, AlertBody, AlertDescription, AlertTitle } from "./alert";
import { Button } from "./button";
import { Field, Label } from "./fieldset";
import { Input } from "./input";
import {
  PrivateGroupActions,
  RoomConnectionChoice,
} from "./RoomConnectionChoice";
import { ServerNotice } from "./alerts/ServerNotice";

interface RoomSetupAlertProps {
  isOpen: boolean;
  setIsOpen: Dispatch<SetStateAction<boolean>>;
}
export default function RoomSetupAlert({
  isOpen,
  setIsOpen,
}: RoomSetupAlertProps) {
  return isOpen ? <OpenRoomSetup setIsOpen={setIsOpen} /> : null;
}

function OpenRoomSetup({ setIsOpen }: Pick<RoomSetupAlertProps, "setIsOpen">) {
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
      <div className='flex items-center justify-between gap-4'>
        <AlertTitle className='text-left text-xl/6 font-bold sm:text-xl/6'>
          Create a room
        </AlertTitle>
        <Button plain type='button' onClick={close} disabled={creating}>
          Cancel
        </Button>
      </div>
      <AlertDescription className='text-left'>
        Share a name and four PIN words to chat and send files.
      </AlertDescription>
      <AlertBody className='space-y-5'>
        <form className='space-y-3' onSubmit={create}>
          <Field>
            <Label htmlFor={id + "-name"}>Two-word room name</Label>
            <Input
              id={id + "-name"}
              maxLength={160}
              value={name}
              disabled={creating}
              onChange={(e) => {
                setName(e.target.value);
                setError("");
              }}
              placeholder='e.g. Friday Poker'
              autoComplete='off'
              spellCheck={false}
            />
          </Field>
          <RoomConnectionChoice consentOnly />
          <ServerNotice serverUrl={server} acknowledged={acknowledged} />
          {error && (
            <p
              role='alert'
              className='text-sm font-semibold text-red-700 dark:text-red-300'
            >
              {error}
            </p>
          )}
          <Button type='submit' color='orange' disabled={creating}>
            {creating
              ? "Creating…"
              : acknowledged
                ? "Create room"
                : "Agree and create room"}
          </Button>
        </form>
        <fieldset disabled={creating}>
          <PrivateGroupActions onOpen={close} />
        </fieldset>
      </AlertBody>
    </Alert>
  );
}
