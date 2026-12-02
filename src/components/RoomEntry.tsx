import {
  useEffect,
  useId,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
} from "react";
import { useNavigate } from "react-router";
import { readCopiedRoomInvitation } from "../lib/namedRoomLink";
import { BLIND_CHAT_PATH, isBlindInvite } from "../lib/blindChatRoute";
import { peerInviteFragment } from "../lib/privateGroupInviteRoute";
import {
  useConfiguredSignalingServer,
  useServerNotice,
} from "../hooks/useServerNotice";
import { ServerNotice } from "./alerts/ServerNotice";
import { RoomConnectionChoice } from "./RoomConnectionChoice";

export function RoomEntry({ invitedName = "" }: { invitedName?: string }) {
  const id = useId(),
    navigate = useNavigate();
  const [server] = useConfiguredSignalingServer();
  const { acknowledged, acknowledge } = useServerNotice(server);
  const [typedName, setName] = useState<string | undefined>(),
    [pin, setPin] = useState("");
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const active = useRef(true);
  const pinInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  const name = typedName ?? invitedName;
  const paste = (event: ClipboardEvent<HTMLInputElement>) => {
    const text = event.clipboardData.getData("text/plain");
    const fragment = peerInviteFragment(text);
    if (fragment) {
      event.preventDefault();
      setError("");
      if (isBlindInvite(fragment)) void navigate(BLIND_CHAT_PATH + fragment);
      else window.location.hash = fragment;
      return;
    }
    const invite = readCopiedRoomInvitation(text);
    if (!invite) {
      if (text.trimStart().startsWith("Join me at ")) {
        event.preventDefault();
        setPin("");
        setError(
          "This invitation could not be read. Ask your friend to copy and send it again.",
        );
      }
      return;
    }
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
    if (!invite.words) pinInput.current?.focus();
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
      if (!acknowledged) acknowledge();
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
      <p>
        {invitedName
          ? "Enter the four PIN words your friend shared, or paste their invitation below."
          : "Paste your invitation into either field, or type the room name and four PIN words."}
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
              ref={pinInput}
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
        <RoomConnectionChoice consentOnly />
        <ServerNotice serverUrl={server} acknowledged={acknowledged} />
        {error && <p role='alert'>{error}</p>}
        <button className='ex-button' type='submit' disabled={busy}>
          {busy
            ? "Opening…"
            : acknowledged
              ? "Enter room"
              : "Agree and enter room"}
        </button>
      </form>
    </section>
  );
}
