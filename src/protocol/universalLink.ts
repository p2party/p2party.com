import { isRetiredRoomLink } from "@p2party/rooms";
import { isRoomPath, ROOM_PATH } from "../pages/routeTable";
import { roomInviteFragment, siteRoomFragment } from "../lib/roomRoutes";

export const resolveUniversalLinkTarget = (
  value: string,
): string | undefined => {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.hostname !== "p2party.com") return;
    if (url.username !== "" || url.password !== "" || url.port !== "") return;
    if (!isRoomPath(url.pathname)) return;
    // Retired links reach the same explanation as in a browser, never a join.
    if (isRetiredRoomLink(url.href)) return ROOM_PATH + url.search + url.hash;
    if (url.search) return;
    const fragment = roomInviteFragment(url.hash);
    return fragment ? ROOM_PATH + siteRoomFragment(fragment) : undefined;
  } catch {
    return;
  }
};
