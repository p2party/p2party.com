import { InvitationAlert } from "../components/room/InvitationAlert";

import type { Dispatch, ReactNode, SetStateAction } from "react";
import type { PeerRoomShown } from "./peerRoom";
import type { Sighting } from "./receipt";
import type { RoomPeople } from "./roomView";
import type { IdentityAction } from "../pages/routeTable";

export interface RoomTools {
  settings: () => void;
  identity: (action: IdentityAction) => void;
}

export interface RoomSiteMenuProps {
  menu: RoomMenu;
  tools: RoomTools;
}

/**
 * What the room's menu shows of the room on the page: who is here and how to
 * invite someone. The toolbar and the sidebar both draw it from what the
 * room's session shows.
 */
export interface RoomMenu {
  /** A room is on the page. */
  inRoom: boolean;
  people?: RoomPeople;
  /** What each server this room uses can see. */
  receipt?: Sighting[];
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

/** The menu where no room is on the page. */
export const NO_ROOM: RoomMenu = { inRoom: false };

/** The menu of the room on the page. */
export const membersRoomMenu = (shown: PeerRoomShown | null): RoomMenu => ({
  inRoom: true,
  people: shown?.people,
  receipt: shown?.receipt,
  invite: shown?.invitation
    ? {
        label: shown.invitationLabel ?? "Invite to room",
        alert: (isOpen, setIsOpen) => (
          <InvitationAlert isOpen={isOpen} setIsOpen={setIsOpen}>
            {shown.invitation}
          </InvitationAlert>
        ),
      }
    : undefined,
});
