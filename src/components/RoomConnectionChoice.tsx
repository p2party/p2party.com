import { useId, useState, useSyncExternalStore } from "react";
import { openPrivateGroupHost } from "../lib/openPrivateGroup";
import {
  onRoomConnection,
  relayOnly,
  selectRelayOnly,
} from "../lib/roomConnection";

export function RoomConnectionChoice({
  reconnect,
  privateGroup = false,
}: { reconnect?: () => Promise<void>; privateGroup?: boolean } = {}) {
  const name = useId();
  const [working, setWorking] = useState(false),
    [feedback, setFeedback] = useState("");
  const relay = useSyncExternalStore(onRoomConnection, relayOnly, () => false);
  return (
    <details className='room-connection'>
      <summary>
        Connection{" "}
        <strong className={relay ? undefined : "room-default-connection"}>
          {relay ? "Relay only" : "Automatic"}
        </strong>
      </summary>
      <fieldset>
        <legend>How this browser connects on its next room connection</legend>
        <label>
          <input
            type='radio'
            name={name}
            checked={!relay}
            onChange={() => selectRelayOnly(false)}
          />
          <span>
            <b>Automatic</b> Connect directly when possible. Peers may see your
            IP address. An encrypted relay helps when a direct connection fails.
          </span>
        </label>
        <label>
          <input
            type='radio'
            name={name}
            checked={relay}
            onChange={() => selectRelayOnly(true)}
          />
          <span>
            <b>Relay only</b> Keep your IP address out of the connection details
            shared with peers. The relay sees your IP and carries encrypted
            traffic. A relay must be available to connect.
          </span>
        </label>
      </fieldset>
      {reconnect && (
        <div>
          <p>
            Changing the preference applies to your next connection. Reconnect
            to use it in this room now.
          </p>
          <button
            type='button'
            className='room-advanced'
            disabled={working}
            onClick={async () => {
              setWorking(true);
              setFeedback("");
              try {
                await reconnect();
                setFeedback("Room connection restarted.");
              } catch {
                setFeedback(
                  "Could not reconnect. Check the connection or rejoin the room.",
                );
              } finally {
                setWorking(false);
              }
            }}
          >
            {working ? "Reconnecting…" : "Reconnect this room"}
          </button>
          <span role='status'>{feedback}</span>
        </div>
      )}
      {privateGroup && (
        <div>
          <button
            className='room-advanced'
            type='button'
            onClick={() => openPrivateGroupHost(true)}
          >
            Host a private group
          </button>
          <p>
            Start a separate text group. Its members find each other through
            private invitations and keep their own member list.
          </p>
        </div>
      )}
    </details>
  );
}
