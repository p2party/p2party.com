import { useCallback } from "react";

import { useConnectDialog } from "./useConnectDialog";
import { useRoom } from "./useRoom";
import { useServerNotice } from "./useServerNotice";
import { joinNeedsAnswer } from "../lib/autoConnectGate";
import { forgetRoomPin, hasTransientRoomPin } from "../protocol/roomAccess";

/**
 * Whether this room is joined, and how to join it, as the layout and the room
 * view both need it. Joining asks first only when it must: for a PIN this tab
 * does not hold, or for a server this browser was never told about.
 */
export const useJoinRoom = () => {
  const {
    roomUrl,
    roomId,
    roomPolicy,
    signalingServerUrl,
    disconnectFromRoom,
    disconnectFromSignalingServer,
  } = useRoom({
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

  /** Undo a Cancel or a Leave: ask if something must be answered, else join. */
  const join = useCallback(() => {
    setWasDismissed(false);
    if (needsAnswer) setIsOpen(true);
  }, [needsAnswer, setIsOpen, setWasDismissed]);

  /**
   * Leave the room: nobody in it can reach this browser and it stops being
   * introduced to newcomers. Marked as declined first, so neither the layout
   * nor the room's retry clock joins it again; the messages stay saved.
   */
  const leave = useCallback(async () => {
    if (roomUrl) forgetRoomPin(roomUrl);
    setIsOpen(false);
    setWasDismissed(true);
    try {
      if (roomId) await disconnectFromRoom(roomId);
    } finally {
      await disconnectFromSignalingServer();
    }
  }, [
    disconnectFromRoom,
    disconnectFromSignalingServer,
    roomId,
    roomUrl,
    setIsOpen,
    setWasDismissed,
  ]);

  return {
    ...dialog,
    roomUrl,
    pinRequired,
    hasPin,
    serverAcknowledged: acknowledged,
    needsAnswer,
    join,
    leave,
  };
};
