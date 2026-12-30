import type { DynamicGroupState } from "@p2party/rooms";

export type DeliveryBreakdown = {
  waiting: string[];
  stored: string[];
  delivered: string[];
  unconfirmed: boolean;
};

/** Compare member IDs, never display names. An original recipient who left
 * without confirming cannot be counted as delivered by subtraction. */
export function roomDelivery(
  { audience, waiting, stored }: DynamicGroupState["pendingTexts"][number],
  label: (id: string) => string,
  unconfirmed: boolean,
): DeliveryBreakdown {
  const absent = new Set(waiting);
  const copies = new Set(stored);
  return {
    waiting: waiting.filter((id) => !copies.has(id)).map(label),
    stored: waiting.filter((id) => copies.has(id)).map(label),
    delivered: unconfirmed
      ? []
      : (audience ?? []).filter((id) => !absent.has(id)).map(label),
    unconfirmed,
  };
}

export function deliveryCaption(state: DeliveryBreakdown, queued: boolean) {
  const { waiting, stored, delivered, unconfirmed } = state;
  const counts = [
    delivered.length && delivered.length + " delivered",
    stored.length && stored.length + " stored for pickup",
    waiting.length && waiting.length + (queued ? " queued" : " pending"),
    unconfirmed && "Unconfirmed recipient",
  ].filter(Boolean);
  return {
    label:
      counts.length > 1
        ? counts.join(" · ")
        : stored.length
          ? "Stored for pickup"
          : queued
            ? "Queued"
            : "Sending",
    detail: [
      ...delivered.map((name) => name + " · delivered"),
      ...stored.map((name) => name + " · stored for pickup"),
      ...waiting.map((name) => name + (queued ? " · queued" : " · waiting")),
      ...(unconfirmed ? ["A member left before confirming delivery."] : []),
    ],
  };
}
