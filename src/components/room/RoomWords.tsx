import { WordsChoice } from "../RoomFacts";

import type { PeerRoomSession } from "../../hooks/usePeerRoomSession";

/**
 * Joining by words and a PIN, beside the room's link: the switch for the
 * person managing invitations, who keeps the words available while they are
 * here, and the words while they work. Everyone else sees whether it is on.
 */
export function RoomWords({ room }: { room: PeerRoomSession }) {
  const { words } = room;
  return (
    <fieldset className='room-words'>
      <legend className='sr-only'>Words and PIN</legend>
      {room.isHost ? (
        <WordsChoice
          checked={words.on}
          disabled={words.busy || words.pending}
          change={(on) => void words.set(on)}
        />
      ) : (
        <p>
          {words.on
            ? "People can join with this room’s words and PIN."
            : "Joining with words and a PIN is off."}{" "}
          Only the person managing invitations can turn it on.
        </p>
      )}
      {words.pending && <p role='status'>Waiting for members to confirm…</p>}
      {words.stale && (
        <p role='status'>These words stopped working when a member left.</p>
      )}
      {words.on && !words.stale && words.name && words.pin && (
        <dl className='room-words-values'>
          <dt>Words</dt>
          <dd aria-label='Room words'>{words.name}</dd>
          <dt>PIN</dt>
          <dd aria-label='PIN'>{words.pin}</dd>
        </dl>
      )}
    </fieldset>
  );
}
