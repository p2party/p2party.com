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
