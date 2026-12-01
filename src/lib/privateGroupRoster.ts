export const PRIVATE_GROUP_SEATS = ["host", "guest1", "guest2"] as const;
export type PrivateGroupSeat = (typeof PRIVATE_GROUP_SEATS)[number];
export type PrivateGroupGuestSeat = Exclude<PrivateGroupSeat, "host">;
export type PrivateGroupContact = {
  version: 1;
  groupId: string;
  seat: PrivateGroupSeat;
  identity: string;
  fingerprint: string;
};
export type PrivateGroupRoster = Readonly<
  Record<PrivateGroupSeat, Readonly<PrivateGroupContact>>
>;
const publicKey = /^[0-9a-f]{64}$/;
export function validGroupId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{32}$/.test(value);
}
export function validatePrivateGroupContact(
  value: unknown,
  groupId: string,
  seat: PrivateGroupSeat,
): PrivateGroupContact {
  if (
    !validGroupId(groupId) ||
    !PRIVATE_GROUP_SEATS.includes(seat) ||
    !value ||
    typeof value !== "object"
  )
    throw new Error("Invalid private group contact.");
  const c = value as Partial<PrivateGroupContact>;
  if (
    c.version !== 1 ||
    c.groupId !== groupId ||
    c.seat !== seat ||
    typeof c.identity !== "string" ||
    !publicKey.test(c.identity) ||
    typeof c.fingerprint !== "string" ||
    !publicKey.test(c.fingerprint)
  )
    throw new Error("Contact card does not match this group and seat.");
  return Object.freeze({
    version: 1,
    groupId,
    seat,
    identity: c.identity,
    fingerprint: c.fingerprint,
  });
}
export function privateGroupRoster(
  own: PrivateGroupContact,
  cards: readonly PrivateGroupContact[],
): PrivateGroupRoster {
  if (!Array.isArray(cards) || cards.length !== 3)
    throw new Error("Pin all three contact cards.");
  const roster = {} as Record<PrivateGroupSeat, PrivateGroupContact>;
  for (const seat of PRIVATE_GROUP_SEATS) {
    roster[seat] = validatePrivateGroupContact(
      cards.find((card) => card?.seat === seat),
      own.groupId,
      seat,
    );
  }
  if (
    roster[own.seat].identity !== own.identity ||
    roster[own.seat].fingerprint !== own.fingerprint
  )
    throw new Error("Your public contact is missing from this roster.");
  if (
    new Set(cards.map((c) => c.identity)).size !== 3 ||
    new Set(cards.map((c) => c.fingerprint)).size !== 3
  )
    throw new Error(
      "Each group member needs a distinct identity and certificate.",
    );
  return Object.freeze(roster);
}

// All fields following the fixed domain have fixed lengths and the roles have
// a fixed order. The SDK authenticates these bytes as its channel identifier.
export function privateGroupBinding(roster: PrivateGroupRoster) {
  return new TextEncoder().encode(
    "p2party-private-group-v1/" +
      roster.host.groupId +
      "/" +
      PRIVATE_GROUP_SEATS.map(
        (seat) => roster[seat].identity + roster[seat].fingerprint,
      ).join(""),
  );
}
