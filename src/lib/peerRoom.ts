import { useSyncExternalStore, type ReactNode } from "react";

import type {
  DynamicGroupInvite,
  RoomLookupSession,
  VolunteerExchange,
} from "@p2party/rooms";
import type { GroupHandoff, SeatHandoff } from "./groupHandoff";
import type { Sighting } from "./receipt";
import type { RoomPeople, RoomView } from "./roomView";

/**
 * A join by words and a PIN this tab had not seen through, kept for a
 * reload: the SDK's record of a join (`SeatHandoff`, whose `joining.link`
 * is empty here), with the words in place of a link. Tab storage holds it,
 * as it holds a link join's link.
 */
export type WordsSeat = SeatHandoff & { words: { name: string; pin: string } };

/** Whether a kept join is one by words and a PIN. */
export const isWordsSeat = (seat: SeatHandoff): seat is WordsSeat => {
  const { words } = seat as Partial<WordsSeat>;
  return typeof words?.name === "string" && typeof words.pin === "string";
};

/** Two people a volunteer is introducing, and the invitation one of them holds. */
export interface VolunteerGroup {
  channel: VolunteerExchange;
  offer?: DynamicGroupInvite;
}

/**
 * A room kept by its members that this tab is asked to open. It is handed
 * over in memory. A live host also exposes its current guest invitation in
 * the room URL. Words, PINs and reload credentials stay out of that URL.
 */
export type PeerRoomRequest =
  | {
      kind: "create";
      /** Show the setup step first, as a paid introduction's return does. */
      configure?: boolean;
      initialLookup?: RoomLookupSession;
      /** Let people join with words and a PIN from the start. */
      words?: boolean;
    }
  | {
      kind: "join";
      fragment: string;
      /** A hand-carried offer opened on the hosted room page. */
      hostedCode?: boolean;
      /** The identity this tab began joining with, before it reloaded. */
      seat?: SeatHandoff;
    }
  | { kind: "restore"; handoff: GroupHandoff }
  /** The tab reloaded out of a room of an earlier release. */
  | { kind: "retired" }
  | { kind: "volunteer"; volunteer: VolunteerGroup }
  | {
      kind: "door";
      /** The room's two words, one space apart. */
      name: string;
      /** Its four PIN words, one space apart. */
      pin: string;
      /** The identity this tab began joining with, before it reloaded. */
      seat?: WordsSeat;
    };

/** What an open room shows: the page's view, and what its menu lists. */
export interface PeerRoomShown {
  view: RoomView;
  /** The certified reusable invitation, or a tab-local address after revocation. */
  roomAddress?: { id: string; fragment: string };
  /** Who is in the room, once the visitor is. */
  people?: RoomPeople;
  /** The invitation panel, for the menu's Invite to room. */
  invitation?: ReactNode;
  invitationLabel?: string;
  /** What each server this room uses can see, for the sidebar's Server. */
  receipt?: Sighting[];
  /**
   * While the visitor is in the room: leave it, telling the others first.
   * Resolves true once this tab has left; false if the room has not
   * confirmed it yet, and then a second call leaves regardless.
   */
  leave?: () => Promise<boolean>;
}

interface PeerRoomEntry {
  /** The room this tab is opening or has open; `id` tells two apart. */
  request: (PeerRoomRequest & { id: number }) | null;
  /** This address has been checked for a room to reopen after a reload. */
  examined: boolean;
}

// Which room is open and what it shows change at different rates: a room
// shows something new with every message. They are read apart, so whoever
// holds the room is not drawn again each time it speaks.
const IDLE: PeerRoomEntry = { request: null, examined: false };
let entry = IDLE;
let shown: PeerRoomShown | null = null;
let requests = 0;
const listeners = new Set<() => void>();
const changed = () => {
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Open a room in this tab. The room page shows it. */
export function openPeerRoom(request: PeerRoomRequest) {
  entry = { request: { ...request, id: ++requests }, examined: true };
  shown = null;
  changed();
}

/** The room is over for this tab. */
export function closePeerRoom() {
  if (!entry.request) return;
  entry = { ...entry, request: null };
  shown = null;
  changed();
}

/** A new address must never silently replace a session in this tab. */
export const heldPeerRoom = () =>
  !!entry.request && (!shown || !!shown.leave || !!shown.view.status);

/** Browsing keeps the connection. Stop capture when its controls disappear,
 * including requests still waiting on the browser's permission prompt. */
export function hidePeerRoomPage() {
  if (!heldPeerRoom()) {
    // Discard a preview, invalid link or failed entry with no membership.
    closePeerRoom();
    return;
  }
  const calls = shown?.view.calls?.session;
  if (!calls) return;
  const state = calls.snapshot();
  for (const kind of ["audio", "video"] as const) {
    if (state[kind] || state.pending.includes(kind))
      void calls.setEnabled(kind, false).catch(() => {});
  }
}

/** The address was checked and names no room to reopen. */
export function peerRoomExamined() {
  if (entry.examined) return;
  entry = { ...entry, examined: true };
  changed();
}

/** The open room's session says what the page and its menu show now. */
export function showPeerRoom(id: number, next: PeerRoomShown | null) {
  if (entry.request?.id !== id) return;
  shown = next;
  changed();
}

export const peerRoomEntry = () => entry;

/** The room this tab is opening or has open. */
export const usePeerRoomEntry = () =>
  useSyncExternalStore(subscribe, peerRoomEntry, () => IDLE);

/** What the open room shows now, for the room page and its menu. It changes
 * at every render of the room: a component that renders the room must not
 * read it, or each render of one starts the next. */
export const usePeerRoomShown = () =>
  useSyncExternalStore(
    subscribe,
    () => shown,
    () => null,
  );

/** Whether the open room shows anything yet, for components above it. */
export const usePeerRoomShowing = () =>
  useSyncExternalStore(
    subscribe,
    () => shown !== null,
    () => false,
  );
