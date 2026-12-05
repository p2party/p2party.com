import published from "../content/crypto-policy.json";

export function signingAlgorithmEnabled(
  suite: string,
  allowed: Readonly<typeof published.room> = published.room,
) {
  return allowed.identity.includes(suite);
}

/** The reviewed release can retire a parameter set or a shared dependency.
 * A room's authenticated policy is immutable, including when a tab rejoins. */
export function roomCryptoEnabled(
  room: Readonly<{ wireVersion: number; authMode: string; pqMode: string }>,
  allowed: Readonly<typeof published.room> = published.room,
  requiredSigningSuite?: string,
) {
  return (
    room.wireVersion === 4 &&
    (requiredSigningSuite
      ? signingAlgorithmEnabled(requiredSigningSuite, allowed)
      : allowed.identity.length > 0) &&
    allowed.keyAgreement.includes("X25519") &&
    (room.authMode === "nopin" ||
      (room.authMode === "pin" &&
        allowed.pinAuthentication.includes("CPace"))) &&
    allowed.hybridSuites.includes(room.pqMode)
  );
}

/**
 * Why a room will not open, in words written for the visitor: what happened
 * and what to do about it. The room shows these as they are. Any other error
 * is shown in the SDK's words for its problem (describeProblem).
 */
export class RoomRefusal extends Error {}
