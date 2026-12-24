"use client";

import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router";
import { isRoomPath, ROOM_PATH } from "./routeTable";
import { RoomStart } from "../components/RoomStart";
import {
  Alert,
  AlertActions,
  AlertDescription,
  AlertTitle,
} from "../components/alert";
import { Button } from "../components/button";
import { isRoomInviteFragment } from "../lib/roomAddress";
import RoomPage from "../components/room/RoomPage";
import { useRoomLayout } from "../components/custom/ChatLayout";
import {
  usePeerRoomEntry,
  usePeerRoomShown,
  type PeerRoomRequest,
} from "../lib/peerRoom";

import type { RoomView } from "../lib/roomView";

/**
 * The room page before its room has anything to show: the frame, a name and
 * one line saying what is happening, at once, while the room's code arrives
 * or its address is read.
 */
const openingView = (kind?: PeerRoomRequest["kind"]): RoomView => ({
  key: "opening",
  name: "Room",
  tabTitle: "Room · p2party",
  status: {
    text:
      kind === "join"
        ? "Opening the room link…"
        : kind === "restore"
          ? "Reconnecting…"
          : kind === "door"
            ? "Opening the room…"
            : kind
              ? "Opening your room…"
              : "Opening…",
    tone: "pending",
  },
  messages: null,
  messageCount: 0,
  messagesLabel: "Messages in this room",
  composer: null,
});

/** The page as the server renders it, before this tab knows its room. */
const BEFORE_SCRIPT: RoomView = {
  ...openingView(),
  panels: <noscript>Enable JavaScript to open or join a room.</noscript>,
};

/**
 * The room page: the room this tab holds, as its session describes it
 * (components/PeerRoom), or the opening frame until there is one.
 */
export default function RoomChat() {
  const { membersRoom } = useRoomLayout();
  const { examined } = usePeerRoomEntry();
  const shown = usePeerRoomShown();
  const { key, hash: routeHash } = useLocation();
  const navigate = useNavigate();
  const address = shown?.roomAddress;
  const requestId = membersRoom?.id;
  // Keep the current room alive while another invitation is reviewed.
  // The host may also have rotated the link on this same history entry.
  const other =
    address &&
    routeHash !== address.fragment &&
    isRoomInviteFragment(routeHash) &&
    location.hash === routeHash &&
    (history.state?.roomBoundFragment !== routeHash ||
      (history.state?.roomGroupId && history.state.roomGroupId !== address.id));
  const stay = () => void navigate(ROOM_PATH, { replace: true });
  useEffect(() => {
    if (
      other ||
      !address ||
      requestId === undefined ||
      !isRoomPath(location.pathname)
    )
      return;
    const state = history.state;
    const hash = location.hash;
    if (hash && hash !== address.fragment && state?.roomBoundFragment !== hash)
      return;
    if (
      hash === address.fragment &&
      state?.roomGroupId === address.id &&
      state?.roomRequestId === requestId
    )
      return;
    history.replaceState(
      {
        ...state,
        roomGroupId: address.id,
        roomRequestId: requestId,
        roomBoundFragment: address.fragment,
      },
      "",
      ROOM_PATH + location.search + address.fragment,
    );
  }, [key, routeHash, address, requestId, other]);
  return membersRoom ? (
    <>
      <RoomPage
        key={membersRoom.id}
        view={shown?.view ?? openingView(membersRoom.kind)}
      />
      {other && (
        <Alert open onClose={stay}>
          <AlertTitle>Open another invitation?</AlertTitle>
          <AlertDescription>
            This room will stay open here. You can open the invitation in a
            separate tab.
          </AlertDescription>
          <AlertActions>
            <Button plain onClick={stay}>
              Stay here
            </Button>
            <Button
              color='orange'
              href={ROOM_PATH + routeHash}
              target='_blank'
              rel='noopener noreferrer'
              onClick={stay}
            >
              Open in new tab
            </Button>
          </AlertActions>
        </Alert>
      )}
    </>
  ) : examined ? (
    <RoomStart />
  ) : (
    <RoomPage view={BEFORE_SCRIPT} />
  );
}
