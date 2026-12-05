import { InvitationAlert } from "../components/room/InvitationAlert";

import type { Dispatch, ReactNode, SetStateAction } from "react";
import type { PeerRoomShown } from "./peerRoom";
import type { RoomPeople } from "./roomView";

/**
 * What the room's menu shows of the room on the page: who is here and how to
 * invite someone. The toolbar and the sidebar both draw it. A words-and-PIN
 * room fills it from the SDK's store (hooks/useRoomMenu); a room kept by its
 * members from what its session shows.
 */
export interface RoomMenu {
  /** A room is on the page. */
  inRoom: boolean;
  /** The room's members keep it: the room server's tools do not apply. */
  keptByMembers: boolean;
  people?: RoomPeople;
  invite?: {
    label: string;
    /** A link the device's share sheet can take, where the room has one. */
    shareUrl?: string;
    /** The invitation's dialog. */
    alert: (
      isOpen: boolean,
      setIsOpen: Dispatch<SetStateAction<boolean>>,
    ) => ReactNode;
  };
}

/** The menu of a room kept by its members. */
export const membersRoomMenu = (shown: PeerRoomShown | null): RoomMenu => ({
  inRoom: true,
  keptByMembers: true,
  people: shown?.people,
  invite: shown?.invitation
    ? {
        label: "Invite to room",
        alert: (isOpen, setIsOpen) => (
          <InvitationAlert isOpen={isOpen} setIsOpen={setIsOpen}>
            {shown.invitation}
          </InvitationAlert>
        ),
      }
    : undefined,
});
