import { RoomConnectionChoice } from "./RoomConnectionChoice";
import {
  useRef,
  useState,
  type Dispatch,
  type FormEvent,
  type SetStateAction,
} from "react";
import { useNavigate } from "react-router";
import { useLocalStorage } from "usehooks-ts";
import {
  Alert,
  AlertActions,
  AlertBody,
  AlertDescription,
  AlertTitle,
} from "./alert";
import { Button } from "./button";
import { Description, Field, Label } from "./fieldset";
import { Input } from "./input";
import { ServerNotice } from "./alerts/ServerNotice";
import { useServerNotice } from "../hooks/useServerNotice";
import {
  DEFAULT_SIGNALING_URL,
  SIGNALING_SERVER_KEY,
} from "../lib/serverNotice";

interface RoomSetupAlertProps {
  isOpen: boolean;
  setIsOpen: Dispatch<SetStateAction<boolean>>;
}
export default function RoomSetupAlert({
  isOpen,
  setIsOpen,
}: RoomSetupAlertProps) {
  const navigate = useNavigate();
  const [server] = useLocalStorage(SIGNALING_SERVER_KEY, DEFAULT_SIGNALING_URL);
  const { acknowledged, acknowledge } = useServerNotice(server);
  const [name, setName] = useState(""),
    [error, setError] = useState(""),
    [creating, setCreating] = useState(false);
  const pending = useRef(false);
  const close = () => {
    if (pending.current) return;
    setName("");
    setError("");
    setIsOpen(false);
  };
  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (pending.current) return;
    pending.current = true;
    setCreating(true);
    setError("");
    try {
      const { openNamedRoom } = await import("../protocol/namedRoom");
      const path = await openNamedRoom({ create: true, name });
      acknowledge();
      await navigate(path);
      setName("");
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
    <Alert open={isOpen} onClose={close} size='md'>
      <AlertTitle>Create a room</AlertTitle>
      <AlertDescription>
        Give your room a two-word name. We’ll generate four PIN words for the
        people you invite.
      </AlertDescription>
      <form onSubmit={create}>
        <AlertBody className='space-y-4'>
          <Field>
            <Label htmlFor='create-room-name'>Two-word room name</Label>
            <Input
              id='create-room-name'
              maxLength={160}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError("");
              }}
              placeholder='e.g. Friday Poker'
              autoComplete='off'
              spellCheck={false}
            />
            <Description>
              Leave this blank to have your browser choose both words.
            </Description>
          </Field>
          <RoomConnectionChoice />
          {!acknowledged && <ServerNotice serverUrl={server} />}
          {error && (
            <p
              role='alert'
              className='text-sm font-semibold text-red-700 dark:text-red-300'
            >
              {error}
            </p>
          )}
        </AlertBody>
        <AlertActions>
          <Button plain onClick={close} disabled={creating}>
            Cancel
          </Button>
          <Button type='submit' color='orange' disabled={creating}>
            {creating ? "Creating…" : "Create room"}
          </Button>
        </AlertActions>
      </form>
    </Alert>
  );
}
