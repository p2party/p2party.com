/**
 * The room auto-connect decision, lifted out of ChatLayout so it is testable.
 *
 * The layout owns room admission; SDK 0.14.8 owns reconnection after admission.
 * Clearing the admission on socket loss bypasses the SDK's backoff and its
 * terminal 1008 refusal, so two tabs can evict one another hundreds of times.
 */

export interface AutoConnectGateInput {
  readonly roomUrl: string | undefined;
  /** The address could not be opened, or conflicts with the saved room. */
  readonly hasInviteProblem: boolean;
  readonly pinRequired: boolean;
  readonly hasPin: boolean;
  /** This browser was told what the current signaling server sees. */
  readonly serverAcknowledged: boolean;
  readonly pressedCancelInConnect: boolean;
  readonly alertIsOpen: boolean;
  readonly isConnected: boolean;
  readonly isEstablishingConnection: boolean;
  /**
   * The SDK holds this room: a join of it started in this tab. It still holds
   * it after Leave, so this alone does not mean joined.
   */
  readonly roomHeld: boolean;
  readonly attemptedRoomUrl: string | null;
}

/**
 * Whether the signaling socket is this room's. One socket carries every room
 * the SDK holds, so a socket that is up serves this room only once the SDK
 * holds it; up for another room, it does not, and this room still needs a join.
 */
const socketServesRoom = (input: AutoConnectGateInput): boolean =>
  input.roomHeld && (input.isConnected || input.isEstablishingConnection);

/**
 * Whether joining needs the visitor first: a PIN room with no PIN in memory,
 * or a signaling server this browser has not been told about. Anything else
 * joins without asking, which is what lets the person who just made a room
 * walk into it without a second "join this room?".
 */
export const joinNeedsAnswer = (input: {
  readonly pinRequired: boolean;
  readonly hasPin: boolean;
  readonly serverAcknowledged: boolean;
}): boolean =>
  (input.pinRequired && !input.hasPin) || !input.serverAcknowledged;

export const shouldAutoConnect = (input: AutoConnectGateInput): boolean =>
  input.roomUrl !== undefined &&
  input.roomUrl.length > 0 &&
  !input.hasInviteProblem &&
  !joinNeedsAnswer(input) &&
  !input.pressedCancelInConnect &&
  !input.alertIsOpen &&
  !socketServesRoom(input) &&
  !input.isEstablishingConnection &&
  input.attemptedRoomUrl !== input.roomUrl;

/** Advance the actual admission latch for one layout effect pass. */
export const advanceAutoConnectAttempt = (
  input: AutoConnectGateInput,
): { attemptedRoomUrl: string | null; shouldConnect: boolean } => {
  // Manual Connect bypasses the auto-connect branch. Observe its socket as
  // well, or its first later disconnect would still trigger an automatic retry.
  const admittedRoom =
    input.roomUrl && socketServesRoom(input)
      ? input.roomUrl
      : input.attemptedRoomUrl;
  const shouldConnect = shouldAutoConnect({
    ...input,
    attemptedRoomUrl: admittedRoom,
  });
  return {
    shouldConnect,
    attemptedRoomUrl:
      input.alertIsOpen || input.pressedCancelInConnect
        ? null
        : shouldConnect
          ? (input.roomUrl ?? null)
          : admittedRoom,
  };
};
