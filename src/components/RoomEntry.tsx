import {
  useId,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
} from "react";
import { useNavigate } from "react-router";
import { useHydrated } from "../hooks/useHydrated";
import {
  BLIND_CHAT_PATH,
  BLIND_GROUP_INVITE_PREFIX,
  ROLLING_GROUP_INVITE_PREFIX,
  isBlindInvite,
  isRetiredRoomLink,
} from "@p2party/rooms";
import { openPeerRoom, usePeerRoomShown } from "../lib/peerRoom";
import { pastedInviteFragment, siteRoomFragment } from "../lib/roomRoutes";
import { ROOM_PATH } from "../pages/routeTable";
import { roomWords } from "../lib/roomWordCompletion";
import { RoomAgreement, RoomJoinAction } from "./alerts/ServerNotice";
import RoomWordInput from "./room/RoomWordInput";
import {
  FastRoomReconnection,
  RoomConnectionChoice,
  WORDS_ARRIVAL_FACT,
} from "./RoomFacts";

/**
 * Join a room: paste its link, or type its two words and its four PIN words.
 * The words open the room page, which looks for the room. A tab holds one
 * room: if the visitor is in one, the form asks first, then leaves it
 * properly, telling the others, before it opens the next.
 */
export function RoomEntry({
  manualEntry = false,
}: { manualEntry?: boolean } = {}) {
  const id = useId(),
    navigate = useNavigate();
  const [name, setName] = useState(""),
    [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const pinInput = useRef<HTMLInputElement>(null);
  const open = usePeerRoomShown();
  // The page is pre-rendered: a press before the script runs would submit
  // the form natively, reload the page and lose what was typed.
  const hydrated = useHydrated();
  /** What the form opens once the visitor agrees to leave their room. */
  const [next, setNext] = useState<{ go: () => void } | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const go = (opening: () => void) => {
    if (open?.leave) setNext({ go: opening });
    else opening();
  };
  const leaveAndGo = async () => {
    if (!next) return;
    setLeaving(true);
    const left = (await open?.leave?.()) ?? true;
    setLeaving(false);
    if (!left) {
      setUnconfirmed(true);
      return;
    }
    setNext(null);
    setUnconfirmed(false);
    next.go();
  };
  /** A link or a copied invitation opens what it names. */
  const route = (text: string): boolean => {
    const fragment = pastedInviteFragment(text);
    if (fragment) {
      setError("");
      go(() => {
        if (isBlindInvite(fragment)) void navigate(BLIND_CHAT_PATH + fragment);
        else if (fragment.startsWith("#" + BLIND_GROUP_INVITE_PREFIX))
          void navigate(ROOM_PATH + siteRoomFragment(fragment));
        else if (fragment.startsWith("#" + ROLLING_GROUP_INVITE_PREFIX)) {
          // A saved client's link opens at the site root. Preserve its
          // download flow even when someone pastes it on the room page.
          const hostedCode =
            !URL.canParse(text) || new URL(text).pathname === ROOM_PATH;
          openPeerRoom({ kind: "join", fragment, hostedCode });
          void navigate(ROOM_PATH);
        } else window.location.hash = fragment;
      });
      return true;
    }
    if (!isRetiredRoomLink(text)) return false;
    // The room page says the link is retired.
    go(() => {
      openPeerRoom({ kind: "join", fragment: text });
      void navigate(ROOM_PATH);
    });
    return true;
  };
  const paste = (event: ClipboardEvent<HTMLInputElement>) => {
    if (route(event.clipboardData.getData("text/plain")))
      event.preventDefault();
  };
  const enter = (event: FormEvent) => {
    event.preventDefault();
    if (route(name)) return;
    const nameWords = roomWords(name),
      pinWords = roomWords(pin);
    if (nameWords.length !== 2) {
      setError("Enter the room’s two words.");
      return;
    }
    if (pinWords.length !== 4) {
      setError("Enter the four PIN words in order.");
      pinInput.current?.focus();
      return;
    }
    go(() => {
      openPeerRoom({
        kind: "door",
        name: nameWords.join(" "),
        pin: pinWords.join(" "),
      });
      void navigate(ROOM_PATH);
    });
  };
  return (
    <section className='room-entry' aria-label='Enter a room'>
      <form className='named-room-form' onSubmit={enter}>
        <div className='room-entry-line named-room-entry'>
          <div className='named-room-field'>
            <label htmlFor={id + "-name"}>
              {manualEntry ? "Room words" : "Link or room name"}
            </label>
            <RoomWordInput
              id={id + "-name"}
              kind='name'
              acceptsLink
              value={name}
              onValueChange={setName}
              onPaste={paste}
              placeholder={
                manualEntry ? "Two words" : "Paste a link or type two words"
              }
              required
            />
          </div>
          <div className='named-room-field'>
            <label htmlFor={id + "-pin"}>Four-word PIN</label>
            <RoomWordInput
              id={id + "-pin"}
              kind='pin'
              placeholder={manualEntry ? "Four words in order" : undefined}
              inputRef={pinInput}
              value={pin}
              onValueChange={setPin}
              onPaste={paste}
            />
          </div>
        </div>
        <p className='room-entry-note'>{WORDS_ARRIVAL_FACT}</p>
        {manualEntry ? (
          <details className='room-start-privacy'>
            <summary>Reconnection settings</summary>
            <FastRoomReconnection />
          </details>
        ) : (
          <FastRoomReconnection />
        )}
        <RoomConnectionChoice consentOnly />
        {error && <p role='alert'>{error}</p>}
        {next ? (
          <div role='alertdialog' aria-label='Leave your room?'>
            <p>
              {unconfirmed
                ? "The room hasn’t confirmed that you left. You can leave anyway."
                : "Joining another room in this tab leaves your current room and clears its local history and return key."}
            </p>
            <RoomAgreement
              action={unconfirmed ? "Leave anyway and join" : "Leave and join"}
            />
            <button
              className='ex-button'
              type='button'
              disabled={leaving}
              onClick={() => void leaveAndGo()}
            >
              {leaving
                ? "Leaving…"
                : unconfirmed
                  ? "Leave anyway and join"
                  : "Leave and join"}
            </button>{" "}
            <button
              className='room-advanced'
              type='button'
              disabled={leaving}
              onClick={() => {
                setNext(null);
                setUnconfirmed(false);
              }}
            >
              Stay in my room
            </button>
          </div>
        ) : manualEntry ? (
          <button
            type='submit'
            className='room-start-join-button'
            aria-describedby='room-start-terms'
            disabled={!hydrated}
          >
            Join room
          </button>
        ) : (
          <RoomJoinAction>
            <button className='ex-button' type='submit' disabled={!hydrated}>
              Join room
            </button>
          </RoomJoinAction>
        )}
      </form>
    </section>
  );
}
