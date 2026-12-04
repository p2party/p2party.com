import p2party from "./sdk";
import { rememberRoomAccess, rememberSpokenInvite } from "./roomAccess";
import {
  hasRoomNickname,
  prepareRoomUiTag,
  saveRoomName,
  saveSharedRoomName,
} from "./roomUiKeys";
import {
  EVERYTHING_SPECIFIED,
  localRoomPath,
  rememberLocalRoom,
} from "./localRoomAddress";
import { immediateRoomPolicy } from "./v4";
import {
  namedRoomCryptoEnabled,
  inviteProblemMessage,
} from "../lib/inviteProblems";

export type NamedInviteRequest =
  | { create: true; name: string }
  | { create: false; name: string; words: string };
export type SpokenInvite = { name: string; words: string };
type Derived = SpokenInvite & { capability: Uint8Array; pin: Uint8Array };

function derive(request: NamedInviteRequest): Promise<Derived> {
  const worker = new Worker(new URL("./namedRoom.worker.ts", import.meta.url), {
    type: "module",
  });
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timeout);
      worker.terminate();
    };
    const timeout = setTimeout(() => {
      stop();
      reject(Error("Room setup timed out. Try again."));
    }, 60000);
    worker.onmessage = ({
      data,
    }: MessageEvent<Derived | { error: string }>) => {
      stop();
      if ("error" in data) reject(Error(data.error));
      else resolve(data);
    };
    worker.onerror = () => {
      stop();
      reject(Error("Could not load room cryptography. Try again."));
    };
    worker.onmessageerror = () => {
      stop();
      reject(Error("Could not read the room invitation."));
    };
    try {
      worker.postMessage(request);
    } catch (error) {
      stop();
      reject(error);
    }
  });
}

/** A saved reference can only be reopened with words for that same room. */
async function withDerivedRoom<T>(
  request: NamedInviteRequest,
  expectedRoom: string | undefined,
  accept: (room: string, pin: Uint8Array, invitation: SpokenInvite) => T,
) {
  const { capability, pin, ...invitation } = await derive(request);
  try {
    const room = p2party.normalizeRoomCapability(
      p2party.encodeRoomCapabilityBase64Url(capability),
    );
    if (expectedRoom && room !== p2party.normalizeRoomCapability(expectedRoom))
      throw Error("These PIN words do not match this saved room.");
    await prepareRoomUiTag(room);
    return accept(room, pin, invitation);
  } finally {
    capability.fill(0);
    pin.fill(0);
  }
}

/** Checking an invitation for display cannot rejoin a room the user has left. */
export function recoverSpokenInvite(
  expectedRoom: string,
  name: string,
  words: string,
) {
  return withDerivedRoom(
    { create: false, name, words },
    expectedRoom,
    (_room, _pin, invitation) => invitation,
  );
}

export function openNamedRoom(
  request: NamedInviteRequest,
  expectedRoom?: string,
) {
  const policy = immediateRoomPolicy("pin");
  if (!namedRoomCryptoEnabled(policy))
    return Promise.reject(
      new Error(inviteProblemMessage({ kind: "retired-crypto" })),
    );
  return withDerivedRoom(request, expectedRoom, (room, pin, invitation) => {
    saveSharedRoomName(room, invitation.name);
    if (!hasRoomNickname(room))
      saveRoomName(room, invitation.name.replace("-", " "));
    rememberRoomAccess(room, policy, pin);
    rememberSpokenInvite(room, invitation);
    return localRoomPath(rememberLocalRoom(room, policy, EVERYTHING_SPECIFIED));
  });
}
