import { useLocation } from "react-router";

import { useHydrated } from "./useHydrated";
import { usePeerRoomEntry, type PeerRoomRequest } from "../lib/peerRoom";
import { isPrivateGroupInviteFragment } from "@p2party/rooms";
import { ROOM_PATH } from "../lib/roomRoutes";

/**
 * Whether the room page is showing the room this tab holds, and what opened
 * it. The room is opened by PeerIntroductions, which holds it above the
 * pages. Its link is still in the address for a moment, and a reload may be
 * about to reopen one: both are that room's page already.
 *
 * The build cannot see an address's fragment or this tab's storage, so the
 * first render answers no, as the prerendered page does.
 */
export function useMembersRoom(): {
  id?: number;
  kind?: PeerRoomRequest["kind"];
} | null {
  const { pathname, hash } = useLocation();
  const { request, examined } = usePeerRoomEntry();
  const hydrated = useHydrated();
  if (!hydrated || pathname.replace(/\/+$/u, "") + "/" !== ROOM_PATH)
    return null;
  if (request) return request;
  if (isPrivateGroupInviteFragment(hash)) return { kind: "join" };
  return !hash && !examined ? {} : null;
}
