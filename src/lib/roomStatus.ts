import { peopleHere } from "./roomPeople";

/**
 * The one line a joined room shows about itself.
 *
 * It replaces three badges that were also buttons: "Waiting for peers" and
 * "Connected with user … and waiting for messages" disconnected the visitor
 * from the signaling server when clicked, or when focused and Enter was
 * pressed. A status says what is happening and does nothing when touched;
 * leaving is a separate, labelled button beside it.
 */
export type RoomStatusTone = "pending" | "waiting" | "good" | "bad";

export interface RoomStatus {
  readonly text: string;
  readonly tone: RoomStatusTone;
}

/** The line of a room whose session is live: who a message would reach now. */
export const roomStatus = (reachable: number): RoomStatus =>
  reachable > 0
    ? { text: peopleHere(reachable), tone: "good" }
    : { text: "Waiting for others to join", tone: "waiting" };

type RecoveryStage =
  | "peers"
  | "introduction"
  | "door"
  | "relay-busy"
  | "relay-signaling"
  | "relay-data"
  | "waiting";
const recoveryWords: Record<RecoveryStage, string> = {
  peers: "Reconnecting through peers…",
  introduction: "Looking for your peer…",
  door: "Contacting the room…",
  "relay-busy": "Relay busy · trying a direct connection…",
  "relay-signaling": "Restoring a direct connection…",
  "relay-data": "Connecting through a relay…",
  waiting: "Reconnecting · will retry automatically",
};

/** What a live room's session says of its connections. */
export interface LiveRoom {
  readonly isHost: boolean;
  readonly reachable: number;
  /** Seats in the room, this one and paused ones included. */
  readonly members: number;
  readonly reconnecting: boolean;
  readonly recoveryStage?: RecoveryStage;
  /** Voting members this browser lost and is looking for. */
  readonly recoveringCount: number;
  /** Back from a reload and not yet sure the room kept this host. */
  readonly checkingHead: boolean;
}

/** The header's line once the visitor is in the room. */
export function liveRoomStatus(room: LiveRoom): RoomStatus {
  // Old seats may stand paused while the one remaining voter hosts. A host
  // that lost its members, or does not yet know it still hosts, reconnects.
  if (
    room.isHost &&
    room.reachable === 0 &&
    !room.recoveringCount &&
    !room.checkingHead
  )
    return { text: "You are the host", tone: "good" };
  if (room.reachable && room.recoveringCount)
    return {
      text: `${room.reachable} connected · ${room.recoveringCount} reconnecting`,
      tone: "good",
    };
  return room.reconnecting || (room.members > 1 && room.reachable === 0)
    ? {
        text: room.recoveryStage
          ? recoveryWords[room.recoveryStage]
          : "Reconnecting…",
        tone: "pending",
      }
    : roomStatus(room.reachable);
}
