import { Cog8ToothIcon } from "@heroicons/react/20/solid";

import { NavbarItem } from "../navbar";
import { RoomToolbar } from "../room/RoomMenu";

import IdentityDropdown from "../IdentityDropdown";
import DeleteDropdown from "./DeleteDropdown";

import type { RoomSiteMenuProps } from "../../lib/roomMenu";

/**
 * The room's toolbar on a phone, on p2party.com. `menu` says what the room
 * on the page offers; the tools after it are the ones the drawer also holds.
 */
const NavBar = ({ menu, tools }: RoomSiteMenuProps) => {
  const waitingForGuest = menu.people?.count === 1;

  return (
    <RoomToolbar menu={menu}>
      <div className={waitingForGuest ? "hidden" : "contents"}>
        <NavbarItem
          aria-label='Settings'
          title='Settings'
          onClick={tools.settings}
        >
          <Cog8ToothIcon />
        </NavbarItem>

        <IdentityDropdown open={tools.identity} />

        <DeleteDropdown />
      </div>
    </RoomToolbar>
  );
};

export default NavBar;
