import { nameFromRoomLink } from "../lib/namedRoomLink";
import p2party from "./sdk";
import { roomDisplayName } from "./roomUiKeys";
import { resolveRoomInvite } from "./roomAccess";
import { immediateRoomPolicy } from "./v4";
import {
  localRoomPath,
  rememberLocalRoom,
  savedRoomListEntry,
} from "./localRoomAddress";

export async function roomEntryPath(value: string, origin: string) {
  const entry = value.trim();
  if (!entry || entry.length > 2048)
    throw Error(
      "Enter a saved room name, an invitation link or 24 invite words.",
    );
  if (/^(?:https?:|\/|#)/iu.test(entry)) {
    const url = new URL(entry.startsWith("#") ? "/r/" + entry : entry, origin);
    if (
      [origin, "https://p2party.com"].includes(url.origin) &&
      !url.username &&
      !url.password &&
      ["/rooms", "/rooms/"].includes(url.pathname) &&
      !url.search &&
      nameFromRoomLink(url.hash)
    )
      return "/rooms/" + url.hash;
    const invitation = resolveRoomInvite("/r/", url.hash, url.search);
    if (
      ![origin, "https://p2party.com"].includes(url.origin) ||
      url.username ||
      url.password ||
      !["/", "/r", "/r/"].includes(url.pathname) ||
      invitation.kind !== "valid"
    )
      throw Error(
        "Use the full p2party room invitation, including the part after #.",
      );
    return localRoomPath(
      rememberLocalRoom(
        invitation.roomUrl,
        invitation.policy,
        invitation.specifiedPolicy,
      ),
    );
  }
  const normalize = (name: string) =>
    name.trim().replace(/\s+/gu, " ").toLowerCase();
  if (entry.split(/\s+/u).length !== 24) {
    const saved = (await p2party.getAllExistingRooms()).filter(
      (room) => normalize(roomDisplayName(room.roomUrl)) === normalize(entry),
    );
    if (saved.length > 1)
      throw Error(
        "Two saved rooms have that name. Choose one from Your rooms.",
      );
    if (saved.length === 1) {
      const { inviteHref } = savedRoomListEntry(saved[0]!);
      if (inviteHref) return inviteHref;
      throw Error(
        "This saved room uses an older protocol. Ask for a new invitation.",
      );
    }
    throw Error(
      "That name isn’t saved here. Enter the shared room name and four PIN words above, or ask for the invitation link.",
    );
  }
  let capability: Uint8Array | undefined;
  try {
    capability = await p2party.decodeRoomCapabilityWords(normalize(entry));
    return localRoomPath(
      rememberLocalRoom(
        p2party.encodeRoomCapabilityBase64Url(capability),
        immediateRoomPolicy("nopin"),
        {
          wireVersion: false,
          authMode: false,
          pqMode: false,
          coverMode: false,
        },
      ),
    );
  } catch {
    throw Error("Check the spelling and order of the 24 room invite words.");
  } finally {
    capability?.fill(0);
  }
}
