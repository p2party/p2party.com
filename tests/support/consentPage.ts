import { ROOM_RELOAD, saveGroupHandoff } from "../../src/lib/groupHandoff";
/**
 * The page's half of memberInvitationConsent.test.mjs, bundled for the
 * browser: the site's consent storage, and the record a tab keeps across a
 * reload, written by the SDK's own vault in the room's current format, as the
 * room page writes it when the tab goes.
 */
import "../../src/lib/roomEnvironment";
import {
  createDynamicGroup,
  GroupReload,
  memorySeat,
  newDynamicGroupId,
  ROLLING_VERSION,
} from "@p2party/rooms";
import { roomReloadDeadline } from "../../src/lib/groupHandoff";
import { createOneRoomDoor } from "@p2party/rooms";
import { loadSessionWasmBinary } from "../../src/protocol/wasm";

export * from "../../src/lib/serverNotice";

/** What the tab was doing when it went: in its room, or joining one by a
 * link or by freshly generated words, not yet seen through. */
export type Kept = { room: true } | { link: string } | { words: true };

/**
 * Leave in this tab the record its next load finds, under the permissions of
 * `consentGeneration`. A room's record carries its founder's real
 * checkpoint; a join's, the identity it was joining as.
 */
export async function keepForReload(kept: Kept, consentGeneration: string) {
  const seat = memorySeat();
  const { identity, certificate } = await seat.own();
  const vault = await GroupReload.create(identity, certificate, ROOM_RELOAD);
  let saved;
  if ("room" in kept) {
    const room = await createDynamicGroup({
      groupId: newDynamicGroupId(),
      founder: true,
      restored: await seat.own(),
      useStun: false,
    });
    saved = { state: room.checkpoint()! };
    room.close();
  } else {
    const door =
      "words" in kept &&
      (await createOneRoomDoor({ wasmBinary: await loadSessionWasmBinary() }));
    saved = {
      joining: {
        version: ROLLING_VERSION,
        link: "link" in kept ? kept.link : "",
        until: roomReloadDeadline(),
      },
      ...(door && { words: { name: door.name, pin: door.words } }),
    };
  }
  const written = saveGroupHandoff(vault, {
    ...saved,
    consentGeneration,
    discovery: "blind",
    recovery: true,
    lookup: false,
    inviterOnly: false,
  });
  vault.close(true);
  seat.wipe();
  if (!written) throw Error("The vault kept no record for the reload.");
}
