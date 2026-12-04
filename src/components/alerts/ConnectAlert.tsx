import { ConnectionReport } from "../VolunteerControls";
import { openNamedRoom } from "../../protocol/namedRoom";
import { sharedRoomName } from "../../protocol/roomUiKeys";
import { ROOM_RELOAD_MINUTES } from "../../protocol/roomReload";
import { RoomConnectionChoice } from "../RoomConnectionChoice";
import { useState } from "react";

import { Alert, AlertActions, AlertTitle, AlertBody } from "../alert";
import { Button } from "../button";
import RoomWordInput from "../room/RoomWordInput";
import { Input } from "../input";
import { ServerNotice } from "./ServerNotice";

import { useRoom } from "../../hooks/useRoom";
import { useServerNotice } from "../../hooks/useServerNotice";
import {
  hasTransientRoomPin,
  rememberRoomAccess,
} from "../../protocol/roomAccess";
import { coverModeSummary } from "../../protocol/v4";

import type { Dispatch, SetStateAction } from "react";
import type { RoomPolicyV2 } from "p2party";

export interface ConnectAlertProps {
  roomUrl: string;
  isOpen: boolean;
  setIsOpen: Dispatch<SetStateAction<boolean>>;
  setPressedCancel: Dispatch<SetStateAction<boolean>>;
}

/** The room's protocol settings, for whoever wants them, folded away. */
export const JoinDetails = ({ roomPolicy }: { roomPolicy: RoomPolicyV2 }) => (
  <details className='mt-3 text-xs text-zinc-500 dark:text-zinc-400'>
    <summary className='cursor-pointer'>Details</summary>
    <p className='mt-1'>
      Room policy: hybrid ML-KEM-1024 + interactive 3DH,{" "}
      {coverModeSummary(roomPolicy)}
      {roomPolicy.authMode === "pin" ? ", CPace PIN authentication" : ""}.
    </p>
    {roomPolicy.authMode === "pin" && (
      <p className='mt-1'>CPace verifies the shared PIN without sending it.</p>
    )}
    <p className='mt-1'>
      Each new message or file uses a fresh ML-KEM-1024 and HQC category-5 key
      exchange with each recipient.
    </p>
  </details>
);

/**
 * What the dialog says before its buttons, apart from the dialog: a closed
 * Headless UI dialog renders nothing on the server, so this is what a test
 * renders. The notice about the server is there only until this browser has
 * accepted the terms for that server.
 */
export const JoinRoomWords = ({
  serverUrl,
  acknowledged,
  roomPolicy,
  pinLoaded = false,
}: {
  serverUrl: string;
  acknowledged: boolean;
  pinLoaded?: boolean;
  roomPolicy: RoomPolicyV2;
}) => (
  <>
    {!acknowledged && (
      <ServerNotice
        serverUrl={serverUrl}
        allowRelay={roomPolicy.coverMode === "immediate"}
      />
    )}
    {acknowledged && !pinLoaded && roomPolicy.authMode === "pin" && (
      <p className='text-sm text-zinc-700 dark:text-zinc-300'>
        This room needs the PIN from the person who invited you.
      </p>
    )}
    {roomPolicy.coverMode === "scheduled" && (
      <p className='mt-2 text-sm text-zinc-700 dark:text-zinc-300'>
        This room sends on a fixed schedule over a direct connection. If peers
        can only reach each other through a relay, messages and delivery
        receipts wait until they reconnect directly.
      </p>
    )}
    <JoinDetails roomPolicy={roomPolicy} />
  </>
);

const ConnectAlert = ({
  roomUrl,
  isOpen,
  setIsOpen,
  setPressedCancel,
}: ConnectAlertProps) => {
  const { connect, signalingServerUrl, roomPolicy } = useRoom({
    subscribeToMessages: false,
  });
  const { acknowledged, acknowledge } = useServerNotice(signalingServerUrl);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [isConnecting, setIsConnecting] = useState(false);
  const pinRequired = roomPolicy.authMode === "pin";
  const sharedName = sharedRoomName(roomUrl);
  const pinIsLoaded = hasTransientRoomPin(roomUrl);

  const updatePin = (next: string) => {
    setPin(next);
    setError("");
  };

  const handleConnectNow = async () => {
    if (pinRequired && pin.length === 0 && !pinIsLoaded) {
      setError("Enter the room PIN before connecting.");
      return;
    }

    setIsConnecting(true);
    setError("");
    const pinBytes =
      pinRequired && !sharedName && pin.length > 0
        ? new TextEncoder().encode(pin)
        : undefined;
    try {
      if (sharedName && !pinIsLoaded) {
        await openNamedRoom(
          { create: false, name: sharedName, words: pin },
          roomUrl,
        );
      } else if (pinBytes) rememberRoomAccess(roomUrl, roomPolicy, pinBytes);
      else if (!pinRequired) rememberRoomAccess(roomUrl, roomPolicy);
      if (!acknowledged) acknowledge();
      await connect(roomUrl);
      setPin("");
      setIsOpen(false);
      setPressedCancel(false);
    } catch (cause) {
      setIsConnecting(false);
      setError(cause instanceof Error ? cause.message : "Connection failed");
    } finally {
      pinBytes?.fill(0);
    }
  };

  const handleCancelConnect = () => {
    setPin("");
    setError("");
    setIsOpen(false);
    setPressedCancel(true);
  };

  // Escape and a click outside are a Cancel. Closing without saying so left
  // the question unanswered, and the layout asked it again at once.
  const handleClose = () => {
    if (!isConnecting) handleCancelConnect();
  };

  return (
    <Alert open={isOpen} onClose={handleClose} size='sm' className='lg:ml-64'>
      <AlertTitle>
        {acknowledged && pinRequired && !pinIsLoaded
          ? "Enter the room PIN"
          : "Join this room"}
      </AlertTitle>
      <AlertBody>
        <RoomConnectionChoice />
        {pinRequired && !pinIsLoaded && (
          <div className='mb-4 rounded-xl border border-orange-300/70 bg-orange-50/70 p-3 dark:border-orange-800/70 dark:bg-orange-950/25'>
            <label
              htmlFor='join-room-pin'
              className='text-sm font-semibold text-zinc-950 dark:text-white'
            >
              {sharedName
                ? "Four-word PIN for " + sharedName.replace("-", " ")
                : "Room PIN"}
            </label>
            {sharedName ? (
              <RoomWordInput
                id='join-room-pin'
                name='join-room-pin'
                kind='pin'
                value={pin}
                onValueChange={updatePin}
              />
            ) : (
              <Input
                id='join-room-pin'
                name='join-room-pin'
                type='password'
                autoComplete='off'
                value={pin}
                placeholder='Shared secret'
                onChange={(event) => updatePin(event.target.value)}
                className='mt-2'
              />
            )}
            <p className='mt-2 text-xs text-zinc-500 dark:text-zinc-400'>
              {sharedName
                ? `Refresh this tab within ${ROOM_RELOAD_MINUTES} minutes of using the room to rejoin automatically. Leaving locks it immediately.`
                : "The browser checks the PIN without sending it or adding it to the invitation link."}
            </p>
          </div>
        )}

        <JoinRoomWords
          serverUrl={signalingServerUrl}
          acknowledged={acknowledged}
          pinLoaded={pinIsLoaded}
          roomPolicy={roomPolicy}
        />

        {error && <ConnectionReport />}
        {error && (
          <p
            role='alert'
            className='mt-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300'
          >
            {error}
          </p>
        )}
      </AlertBody>
      <AlertActions>
        <Button plain onClick={handleCancelConnect} disabled={isConnecting}>
          Cancel
        </Button>
        <Button
          autoFocus={!pinRequired}
          onClick={handleConnectNow}
          disabled={isConnecting}
        >
          {isConnecting
            ? "Connecting…"
            : acknowledged
              ? "Connect"
              : "Agree and connect"}
        </Button>
      </AlertActions>
    </Alert>
  );
};

export default ConnectAlert;
