import type { ComponentType, ReactNode } from "react";
import type { RoomStatus } from "./roomStatus";

/**
 * What the room page shows, whichever kind of room is behind it.
 *
 * The page (components/room/RoomPage) draws one layout: the header with the
 * room's name, its status and Leave; the notices under it; the panels that
 * stand before the conversation (join, invitation); the transcript; and the
 * composer. A room fills this in from its own state. There are two sources:
 * a words-and-PIN room read from the SDK's store (pages/chat), and a room
 * kept by its members read from its session (components/PeerRoom).
 *
 * The transcript arrives as rows because the two rooms keep a message's bytes
 * in different places, the SDK's store or this tab's memory. Each source
 * turns its records into the same MessageRow, bubble and file card.
 */
export interface RoomView {
  /** Changes when the page shows another conversation, which then opens at
   * its newest message. */
  key: string;
  /** The room's name in the header. Without one the header is not drawn. */
  name?: string;
  /** Rename the room on this device and return the name now shown. Throws
   * when the browser cannot save it. */
  rename?: (name: string) => string;
  /** The tab's title. Counts only: history and the tab strip show it. */
  tabTitle: string;
  /** The header's one line about the room. Null before the visitor is in. */
  status: RoomStatus | null;
  /** Leave the room. */
  leave?: () => void;
  /** Leaving waits for the room to confirm it. */
  leaving?: boolean;
  /** Banners under the header: failures, host changes, queued transfers. */
  notices?: ReactNode;
  /** What stands before the conversation: join, invitation, not joined. */
  panels?: ReactNode;
  /** The transcript's rows, and how many, so the page can follow the newest. */
  messages: ReactNode;
  messageCount: number;
  messagesLabel: string;
  /** Null hides the composer: nobody can write before they are in the room. */
  composer: RoomComposerView | null;
}

interface RoomComposerView {
  /** A message sent now would reach someone. */
  canSend: boolean;
  /** Let the visitor write a draft while members connect. */
  allowDraft?: boolean;
  maxLength?: number;
  /** A file is on its way, so attaching another waits. */
  transferring?: boolean;
  sendText: (text: string) => boolean | Promise<boolean>;
  /** Files, voice recordings included. Absent when the room cannot send any. */
  sendFiles?: (files: FileList) => void;
  /** False while a dropped file would go nowhere: the page refuses the drag. */
  acceptsDrop?: boolean;
}

/** Someone in the room, as the room's menu lists them. */
interface RoomMember {
  id: string;
  name: string;
  you: boolean;
  host: boolean;
}

/** Something the room's menu can do, such as trying its connections again. */
export interface RoomAction {
  label: string;
  icon: ComponentType;
  run: () => void;
}

/**
 * Who is in the room, for the room's menu: the count every room has, the
 * members' names where a room has them, and what the visitor can do about
 * the connections.
 */
export interface RoomPeople {
  /** "Only you", "You and 2 others". */
  summary: string;
  /** People a message would reach now, the visitor included. */
  count: number;
  members?: readonly RoomMember[];
  /** Member-list version, for tools that watch the room change. */
  epoch?: number;
  /** The room has agreed on who hosts next, and who. */
  handoffReady?: boolean;
  successor?: string;
  /** One line under the list, such as what a refresh keeps. */
  note?: string;
  actions: readonly RoomAction[];
}
