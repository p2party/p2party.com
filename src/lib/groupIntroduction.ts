import { connectBlindPeer } from "./blindConnection";
import { blindSecretBytes, makeBlindInvite } from "./blindChatInvite";
import {
  checkoutKey,
  hostedStores,
  passPattern,
  pilot,
  reserveSponsored,
  waitingSeats,
} from "./hostedBlindChat";
import {
  decodePrivateFields,
  encodePrivateFields,
} from "./privateInviteFields";
import { BLIND_GROUP_INVITE_PREFIX } from "./privateGroupInviteRoute";
import { PUBLIC_ORIGIN } from "./resolveInviteOrigin";
import { isKey } from "./rollingGroupKeys";
import { validRollingRoomId } from "./rollingGroupRecords";
import { VOLUNTEER_INTRO_MS } from "./volunteerLimits";
import {
  readRollingInvite,
  readRollingReply,
  rollingInviteLink,
  rollingReplyText,
} from "./rollingGroupInvite";
import type { BlindService } from "./roomConnection";
import type { DynamicGroup, DynamicGroupInvite } from "./dynamicGroupTransport";

export type GroupEntry = {
  groupId: string;
  coordinator: string;
  key: string;
  secret: string;
  expires: number;
  recovery: boolean;
  service?:
    | Extract<BlindService, { kind: "custom" }>
    | { kind: "reserved"; guest: string };
};
export const newGroupEntry = (
  groupId: string,
  coordinator: string,
  recovery: boolean,
): GroupEntry => ({
  groupId,
  coordinator,
  key: checkoutKey(),
  secret: checkoutKey(),
  expires: Date.now() + VOLUNTEER_INTRO_MS,
  recovery,
});
export function groupEntryLink(e: GroupEntry) {
  return (
    PUBLIC_ORIGIN +
    "/#" +
    encodePrivateFields(BLIND_GROUP_INVITE_PREFIX, [
      e.groupId,
      e.coordinator,
      e.key,
      e.secret,
      e.expires,
      e.recovery,
      ...(e.service
        ? [
            e.service.kind === "custom"
              ? ["custom", ...e.service.origins, e.service.windowMs]
              : ["reserved", e.service.guest],
          ]
        : []),
    ])
  );
}
export function readGroupEntry(hash: string): GroupEntry {
  const [
    groupId,
    coordinator,
    key,
    secret,
    expires,
    recovery,
    service,
    ...extra
  ] = decodePrivateFields(
    hash.replace(/^#/u, ""),
    BLIND_GROUP_INVITE_PREFIX,
    2000,
  );
  if (
    !validRollingRoomId(groupId) ||
    !isKey(coordinator) ||
    typeof key !== "string" ||
    !passPattern.test(key) ||
    typeof secret !== "string" ||
    !passPattern.test(secret) ||
    key === secret ||
    !Number.isSafeInteger(expires) ||
    typeof expires !== "number" ||
    expires <= 0 ||
    typeof recovery !== "boolean" ||
    extra.length
  )
    throw Error("Incomplete private group invitation.");
  const entry: GroupEntry = {
    groupId,
    coordinator,
    key,
    secret,
    expires,
    recovery,
  };
  if (service === undefined) return entry;
  if (!Array.isArray(service)) throw Error("Invalid introduction service.");
  if (
    service.length === 2 &&
    service[0] === "reserved" &&
    typeof service[1] === "string" &&
    passPattern.test(service[1])
  ) {
    entry.service = { kind: "reserved", guest: service[1] };
  } else if (
    service.length === 4 &&
    service[0] === "custom" &&
    typeof service[1] === "string" &&
    typeof service[2] === "string" &&
    typeof service[3] === "number"
  ) {
    const { origins, windowMs } = makeBlindInvite(
      service[1],
      service[2],
      service[3],
      blindSecretBytes(secret),
    );
    entry.service = { kind: "custom", origins, windowMs };
  } else throw Error("Invalid introduction service.");
  return entry;
}

type Meet = {
  group: DynamicGroup;
  entry: GroupEntry;
  host: boolean;
  signal: AbortSignal;
  hostSeat?: string;
  onStep?: (message: string) => void;
  reconnect?: string;
  reserve?: boolean;
};
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
/** Blind discovery introduces exactly one pair. Carry the established group's
 * existing, certificate-pinned invitation and reply over that private channel. */
export async function meetGroup({
  group,
  entry,
  host,
  signal,
  onStep,
  reconnect,
  hostSeat,
  reserve = !host,
}: Meet) {
  const life = Math.min(VOLUNTEER_INTRO_MS, entry.expires - Date.now());
  if (life <= 0) throw Error("The invitation expired.");
  const active = AbortSignal.any([signal, AbortSignal.timeout(life)]);
  let seat: string | undefined;
  const service = entry.service;
  if (service?.kind === "reserved") {
    seat = host ? hostSeat : service.guest;
    if (!seat) throw Error("The reserved introduction has expired.");
  } else if (!service) {
    const reservation = reserve
      ? await reserveSponsored(entry.key, active, () =>
          onStep?.(
            "Waiting for a free introduction. This tab will try again automatically…",
          ),
        )
      : await waitingSeats(entry.key, active);
    seat = host ? reservation.host : reservation.guest;
    if (!seat) throw Error("A free introduction could not be reserved.");
  }
  const invite = makeBlindInvite(
    ...(service?.kind === "custom" ? service.origins : hostedStores),
    service?.kind === "custom" ? service.windowMs : pilot.windowMs,
    blindSecretBytes(entry.secret),
  );
  const peer = await connectBlindPeer({
    invite,
    seat,
    signal: active,
    onProgress: (step) => {
      if (step === "discovery")
        onStep?.("Looking for your peer through the blind stores…");
    },
  });
  try {
    onStep?.("Peer found. Checking group membership…");
    if (host) {
      const request = await group.createInvite(reconnect);
      await peer.send(encoder.encode(rollingInviteLink(request)));
      const answer = readRollingReply(
        decoder.decode(await peer.receive(45_000)),
        request,
      );
      await group.acceptAnswer(answer, answer.member);
      await peer.send(encoder.encode("joined"));
    } else {
      const request: DynamicGroupInvite = readRollingInvite(
        decoder.decode(await peer.receive(45_000)),
      );
      if (
        request.groupId !== entry.groupId ||
        request.coordinator.identity !== entry.coordinator
      )
        throw Error("The invitation belongs to another group or host.");
      const answer = await group.answerInvite(request, request.coordinator);
      await peer.send(encoder.encode(rollingReplyText(answer, request)));
      if (decoder.decode(await peer.receive(45_000)) !== "joined")
        throw Error("Unconfirmed group admission.");
    }
  } finally {
    invite.secret.fill(0);
    await peer.stop();
  }
}
