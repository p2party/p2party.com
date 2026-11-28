import { useCallback } from "react";

import { useConnectDialog } from "./useConnectDialog";
import { useRoom } from "./useRoom";
import { useServerNotice } from "./useServerNotice";
import { joinNeedsAnswer } from "../lib/autoConnectGate";
import { hasTransientRoomPin } from "../protocol/roomAccess";

/**
 * Whether this room is joined, and how to join it, as the layout and the room
 * view both need it. Joining asks first only when it must: for a PIN this tab
 * does not hold, or for a server this browser was never told about.
 */
export const useJoinRoom = () => {
  const { roomUrl, roomPolicy, signalingServerUrl } = useRoom({
    subscribeToMessages: false,
  });
  const dialog = useConnectDialog(roomUrl);
  const { acknowledged } = useServerNotice(signalingServerUrl);
  const pinRequired = roomPolicy.authMode === "pin";
  const hasPin = roomUrl ? hasTransientRoomPin(roomUrl) : false;
  const needsAnswer = joinNeedsAnswer({
    pinRequired,
    hasPin,
    serverAcknowledged: acknowledged,
  });
  const { setIsOpen, setWasDismissed } = dialog;

  /** Undo a Cancel: ask if something must be answered, else just join. */
  const join = useCallback(() => {
    setWasDismissed(false);
    if (needsAnswer) setIsOpen(true);
  }, [needsAnswer, setIsOpen, setWasDismissed]);

  return {
    ...dialog,
    roomUrl,
    pinRequired,
    hasPin,
    serverAcknowledged: acknowledged,
    needsAnswer,
    join,
  };
};
