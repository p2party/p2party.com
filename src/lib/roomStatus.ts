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

export interface RoomStatusInput {
  /** Joined and not left, declined or waiting on the join dialog. */
  readonly joined: boolean;
  readonly connected: boolean;
  readonly verified: boolean;
  /** The room is showing that it cannot reach its server. */
  readonly unreachable: boolean;
  /** Others a message would reach now. */
  readonly reachable: number;
  /** Others introduced by the server whose connection is not ready yet. */
  readonly connecting: number;
  /** A secure connection to someone failed; its banner says why. */
  readonly failed: boolean;
}

export const roomStatus = (input: RoomStatusInput): RoomStatus | null => {
  if (!input.joined) return null;
  if (input.reachable > 0)
    return {
      text: peopleHere(input.reachable, input.connecting),
      tone: "good",
    };
  if (input.unreachable)
    return { text: "Room server unavailable", tone: "bad" };
  if (!input.connected)
    return { text: "Connecting to the room server…", tone: "pending" };
  if (!input.verified)
    return { text: "Checking in with the server…", tone: "pending" };
  if (input.connecting > 0)
    return {
      text:
        input.connecting === 1
          ? "Peer found. Connecting…"
          : "Peers found. Connecting…",
      tone: "pending",
    };
  if (input.failed) return { text: "Peer connection failed", tone: "bad" };
  return { text: "Waiting for others to join", tone: "waiting" };
};
