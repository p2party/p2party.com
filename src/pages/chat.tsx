"use client";

import RoomPage from "../components/room/RoomPage";
import { useRoomLayout } from "../components/custom/ChatLayout";
import { usePeerRoomShown, type PeerRoomRequest } from "../lib/peerRoom";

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
        ? "Opening the invitation…"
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
  const shown = usePeerRoomShown();
  return membersRoom ? (
    <RoomPage
      key={membersRoom.id}
      view={shown?.view ?? openingView(membersRoom.kind)}
    />
  ) : (
    <RoomPage view={BEFORE_SCRIPT} />
  );
}
