import {
  useEffect,
  useId,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
} from "react";
import { useNavigate } from "react-router";
import { useLocalStorage } from "usehooks-ts";
import { readCopiedRoomInvitation } from "../lib/namedRoomLink";
import {
  DEFAULT_SIGNALING_URL,
  SIGNALING_SERVER_KEY,
} from "../lib/serverNotice";
import { useServerNotice } from "../hooks/useServerNotice";
import { ServerNotice } from "./alerts/ServerNotice";
import { RoomConnectionChoice } from "./RoomConnectionChoice";

export function RoomEntry({ invitedName = "" }: { invitedName?: string }) {
  const id = useId(),
    navigate = useNavigate();
  const [server] = useLocalStorage(SIGNALING_SERVER_KEY, DEFAULT_SIGNALING_URL);
  const { acknowledged, acknowledge } = useServerNotice(server);
  const [typedName, setName] = useState<string | undefined>(),
    [pin, setPin] = useState("");
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const name = typedName ?? invitedName;
  const paste = (event: ClipboardEvent<HTMLInputElement>) => {
    const invite = readCopiedRoomInvitation(
      event.clipboardData.getData("text/plain"),
    );
    if (!invite) return;
    event.preventDefault();
    if (invitedName && invite.name !== invitedName) {
      setPin("");
      setError(
        "This invitation is for a different room. Open the link in that invitation to join it.",
      );
      return;
    }
    setName(invite.name);
    setPin(invite.words);
    setError("");
  };
  const enter = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const { openNamedRoom } = await import("../protocol/namedRoom");
      const path = await openNamedRoom({ create: false, name, words: pin });
      if (!active.current) return;
      acknowledge();
      setName(undefined);
      setPin("");
      await navigate(path);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open the room.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className='room-entry' aria-label='Enter a room'>
      {!invitedName && <h2>Enter a room</h2>}
      <p>
        {invitedName
          ? "The link filled in the room name. Enter the four PIN words your friend sent, or paste their whole invitation."
          : "Enter the room name and four PIN words, or paste your friend’s whole invitation into either field."}
      </p>
      <form className='named-room-form' onSubmit={enter}>
        <div className='room-entry-line named-room-entry'>
          <label htmlFor={id + "-name"}>
            Two-word room name
            <input
              id={id + "-name"}
              value={name}
              onChange={(e) => setName(e.target.value)}
              onPaste={paste}
              placeholder='e.g. Friday Poker'
              maxLength={160}
              required
              autoComplete='off'
              spellCheck={false}
            />
          </label>
          <label htmlFor={id + "-pin"}>
            Four-word PIN
            <input
              id={id + "-pin"}
              value={pin}
              onChange={(e) => setPin(e.target.value)}
              onPaste={paste}
              type='password'
              placeholder='Four words, in order'
              maxLength={150}
              required
              autoComplete='off'
              spellCheck={false}
            />
          </label>
        </div>
        <RoomConnectionChoice />
        {!acknowledged && <ServerNotice serverUrl={server} />}
        {error && <p role='alert'>{error}</p>}
        <button className='ex-button' type='submit' disabled={busy}>
          {busy ? "Opening…" : "Enter room"}
        </button>
      </form>
    </section>
  );
}
