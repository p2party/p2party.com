import { WordsChoice } from "../RoomFacts";

import type { PeerRoomSession } from "../../hooks/usePeerRoomSession";

/**
 * Joining by words and a PIN, for every member: the switch, and the words
 * while they work. The person managing invitations can turn it on and keeps
 * the words available while they are here; anyone else can turn it off while
 * it is on, and otherwise sees why they cannot turn it on.
 *
 * Folded into one line until opened, so the messages keep the height: the
 * line says whether the words work. The browser keeps it open or closed.
 */
export function RoomWords({ room }: { room: PeerRoomSession }) {
  const { words } = room;
  const state = words.pending
    ? "Waiting for members"
    : words.stale
      ? "Stopped working"
      : words.on
        ? "On"
        : "Off";
  return (
    <details className='room-words'>
      <summary>
        Words and PIN <span className='room-words-state'>{state}</span>
      </summary>
      <fieldset>
        <legend className='sr-only'>Words and PIN</legend>
        {/* What it is opened for first: above the messages it shares a
            height budget with the room's notices. */}
        {words.on && !words.stale && words.name && words.pin && (
          <dl className='room-words-values'>
            <dt>Words</dt>
            <dd aria-label='Room words'>{words.name}</dd>
            <dt>PIN</dt>
            <dd aria-label='PIN'>{words.pin}</dd>
          </dl>
        )}
        {words.pending && <p role='status'>Waiting for members to confirm…</p>}
        {words.stale && (
          <p role='status'>These words stopped working when a member left.</p>
        )}
        <WordsChoice
          checked={words.on}
          disabled={words.busy || words.pending}
          manager={room.isHost}
          chosenServers={room.chosenServers}
          change={(on) => void words.set(on)}
        />
      </fieldset>
    </details>
  );
}
