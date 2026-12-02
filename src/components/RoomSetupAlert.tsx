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
import { openPrivateGroupHost } from "../lib/openPrivateGroup";
import sdk from "../protocol/sdk";
import {
  Alert,
  AlertActions,
  AlertBody,
  AlertDescription,
  AlertTitle,
} from "./alert";
import { Button } from "./button";
import { Field, Label } from "./fieldset";
import { Input } from "./input";
import { RoomConnectionChoice } from "./RoomConnectionChoice";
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
  const [privateLink, setPrivateLink] = useState(false);
  const [configure, setConfigure] = useState(false);
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const pending = useRef(false);
  const close = () => {
    if (!pending.current) setIsOpen(false);
  };
  const create = async (event: FormEvent) => {
    event.preventDefault();
    if (pending.current) return;
    if (privateLink) {
      setIsOpen(false);
      openPrivateGroupHost(false, configure);
      return;
    }
    pending.current = true;
    setCreating(true);
    setError("");
    try {
      const { openNamedRoom } = await import("../protocol/namedRoom");
      const path = await openNamedRoom({ create: true, name });
      acknowledge();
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
      <AlertTitle className='text-left text-xl/6 font-bold sm:text-xl/6'>
        Create a room
      </AlertTitle>
      <AlertDescription className='text-left'>
        Both room types support chat, files and voice. Choose how friends join.
      </AlertDescription>
      <form onSubmit={create}>
        <AlertBody className='space-y-4'>
          <fieldset className='room-invite-method' disabled={creating}>
            <legend className='sr-only'>How friends join</legend>
            <label>
              <input
                type='radio'
                name={id}
                checked={!privateLink}
                onChange={() => {
                  setPrivateLink(false);
                  setError("");
                }}
                aria-labelledby={id + "-named"}
                aria-describedby={id + "-named-info"}
              />
              <span>
                <strong id={id + "-named"}>Room name and PIN</strong>
                <small id={id + "-named-info"}>
                  Share the words aloud or by message. The server sees which
                  devices join.
                </small>
              </span>
            </label>
            <label>
              <input
                type='radio'
                name={id}
                checked={privateLink}
                onChange={() => {
                  setPrivateLink(true);
                  setError("");
                }}
                aria-labelledby={id + "-link"}
                aria-describedby={id + "-link-info"}
              />
              <span>
                <strong id={id + "-link"}>Private group link</strong>
                <small id={id + "-link-info"}>
                  An online host admits guests. Members keep the roster. Direct
                  peers and the introduction servers see your IP address.
                </small>
              </span>
            </label>
          </fieldset>
          {privateLink ? (
            <label className='room-customize'>
              <input
                type='checkbox'
                checked={configure}
                onChange={(e) => setConfigure(e.target.checked)}
              />{" "}
              Choose introduction and recovery settings
            </label>
          ) : (
            <>
              <Field>
                <Label htmlFor={id + "-name"}>Two-word room name</Label>
                <Input
                  id={id + "-name"}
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
              </Field>
              <RoomConnectionChoice consentOnly />
              {!acknowledged && <ServerNotice serverUrl={server} compact />}
            </>
          )}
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
          <Button type='button' plain onClick={close} disabled={creating}>
            Cancel
          </Button>
          <Button type='submit' color='orange' disabled={creating}>
            {creating
              ? "Creating…"
              : privateLink
                ? configure
                  ? "Continue to group settings"
                  : "Create private group"
                : "Create room"}
          </Button>
        </AlertActions>
      </form>
    </Alert>
  );
}
