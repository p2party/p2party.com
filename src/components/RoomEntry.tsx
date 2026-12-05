import {
  useId,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
} from "react";
import { useNavigate } from "react-router";
import { BLIND_CHAT_PATH, isBlindInvite } from "p2party/room";
import { openPeerRoom } from "../lib/peerRoom";
import {
  pastedInviteFragment,
  retiredRoomLink,
  ROOM_PATH,
} from "../lib/roomRoutes";
import { roomWords } from "../lib/roomWordCompletion";
import { RoomAgreement } from "./alerts/ServerNotice";
import RoomWordInput from "./room/RoomWordInput";
import { RoomConnectionChoice, WORDS_ARRIVAL_FACT } from "./RoomFacts";

/**
 * Join a room: paste its link, or type its two words and its four PIN words.
 * The words open the room page, which looks for the room.
 */
export function RoomEntry() {
  const id = useId(),
    navigate = useNavigate();
  const [name, setName] = useState(""),
    [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const pinInput = useRef<HTMLInputElement>(null);
  /** A link or a copied invitation opens what it names. */
  const route = (text: string): boolean => {
    const fragment = pastedInviteFragment(text);
    if (fragment) {
      setError("");
      if (isBlindInvite(fragment)) void navigate(BLIND_CHAT_PATH + fragment);
      else window.location.hash = fragment;
      return true;
    }
    if (!retiredRoomLink(text)) return false;
    // The room page says the link is retired.
    openPeerRoom({ kind: "join", fragment: text });
    void navigate(ROOM_PATH);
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
    openPeerRoom({
      kind: "door",
      name: nameWords.join(" "),
      pin: pinWords.join(" "),
    });
    void navigate(ROOM_PATH);
  };
  return (
    <section className='room-entry' aria-label='Enter a room'>
      <form className='named-room-form' onSubmit={enter}>
        <div className='room-entry-line named-room-entry'>
          <div className='named-room-field'>
            <label htmlFor={id + "-name"}>Link or room name</label>
            <RoomWordInput
              id={id + "-name"}
              kind='name'
              value={name}
              onValueChange={setName}
              onPaste={paste}
              placeholder='Paste a link or type two words'
              required
            />
          </div>
          <div className='named-room-field'>
            <label htmlFor={id + "-pin"}>Four-word PIN</label>
            <RoomWordInput
              id={id + "-pin"}
              kind='pin'
              inputRef={pinInput}
              value={pin}
              onValueChange={setPin}
              onPaste={paste}
            />
          </div>
        </div>
        <p>{WORDS_ARRIVAL_FACT}</p>
        <RoomConnectionChoice consentOnly />
        {error && <p role='alert'>{error}</p>}
        <RoomAgreement />
        <button className='ex-button' type='submit'>
          Join room
        </button>
      </form>
    </section>
  );
}
