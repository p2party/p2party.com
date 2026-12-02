import { useState, useSyncExternalStore } from "react";
import { openPrivateGroupHost } from "../lib/openPrivateGroup";
import {
  onRoomConnection,
  requiresDirectConsent,
  allowDirectConnections,
  inviterOnlyPreference,
  selectInviterOnly,
} from "../lib/roomConnection";

export function RoomConnectionChoice({
  reconnect,
  privateGroup = false,
  consentOnly = false,
}: {
  reconnect?: () => Promise<void>;
  privateGroup?: boolean;
  consentOnly?: boolean;
} = {}) {
  const [working, setWorking] = useState(false),
    [feedback, setFeedback] = useState("");
  const needsConsent = useSyncExternalStore(
    onRoomConnection,
    requiresDirectConsent,
    () => false,
  );
  const inviterOnly = useSyncExternalStore(
    onRoomConnection,
    inviterOnlyPreference,
    () => false,
  );
  if (consentOnly && !needsConsent) return null;
  return (
    <details className='room-connection' open={consentOnly || undefined}>
      <summary>
        Connection{" "}
        <strong
          className={needsConsent ? undefined : "room-default-connection"}
        >
          {needsConsent ? "Permission needed" : "Peer to peer"}
        </strong>
      </summary>
      <fieldset>
        <legend>Peer connections</legend>
        <p>
          Messages, files and voice travel between browsers. A connected peer
          can see your network address.
        </p>
        {needsConsent && (
          <div>
            <p>
              This browser previously required a server relay. Allow direct
              connections to join rooms on this device.
            </p>
            <button
              type='button'
              className='room-advanced'
              onClick={allowDirectConnections}
            >
              Allow direct connections
            </button>
          </div>
        )}
        {!consentOnly && (
          <label>
            <input
              type='checkbox'
              checked={inviterOnly}
              onChange={(event) => selectInviterOnly(event.target.checked)}
            />
            <span>
              In private groups, connect only to my inviter. Other members send
              through them.
            </span>
          </label>
        )}
      </fieldset>
      {reconnect && (
        <div>
          <p>
            Reconnect if this room has stopped receiving messages after a
            network change.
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
          <button
            type='button'
            className='room-advanced'
            onClick={() => openPrivateGroupHost(true, true)}
          >
            Private group settings
          </button>
          <p>
            Invite people privately to chat, send files and record voice
            messages. The member list stays on their devices.
          </p>
        </div>
      )}
    </details>
  );
}
