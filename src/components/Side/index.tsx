import {
  ArrowTopRightOnSquareIcon,
  Cog8ToothIcon,
} from "@heroicons/react/20/solid";
import { ROOM_PATH } from "../../pages/routeTable";

import { SidebarHeading, SidebarItem, SidebarSection } from "../sidebar";

import { ConnectionReport } from "../VolunteerControls";
import { RoomSidebar } from "../room/RoomMenu";
import { ServerReceipt } from "../room/ServerReceipt";
import IdentityDropdown from "../IdentityDropdown";
import DeleteDropdown from "./DeleteDropdown";

import p2party from "../../protocol/sdk";

import type { RoomSiteMenuProps } from "../../lib/roomMenu";

/**
 * The room's menu on p2party.com: the sidebar on a wide screen, the drawer
 * on a phone. `menu` says what the room on the page offers; Settings, this
 * device's tools and the server are the site's.
 */
const SideBar = ({ menu, tools }: RoomSiteMenuProps) => {
  return (
    // The logo that goes home and the account menu are in the site's header
    // above this, as on every other page.
    <RoomSidebar
      menu={menu}
      settings={
        <>
          <SidebarItem onClick={tools.settings}>
            <span className='flex min-w-0 items-center gap-3'>
              <Cog8ToothIcon className='size-9 lg:size-7' />
              <span className='min-w-0'>
                <span className='block truncate text-sm/5 font-medium text-(--site-ink)'>
                  Settings
                </span>
              </span>
            </span>
          </SidebarItem>
        </>
      }
      footer={
        <SidebarSection>
          <details className='sidebar-connection-info'>
            <summary>Server</summary>
            {menu.receipt && <ServerReceipt lines={menu.receipt} />}
            <ConnectionReport copyOnly />
            <SidebarHeading>Using p2party-js v{p2party.VERSION}</SidebarHeading>
          </details>
        </SidebarSection>
      }
    >
      {menu.people && (
        <SidebarItem href={ROOM_PATH} target='_blank' rel='noopener noreferrer'>
          <ArrowTopRightOnSquareIcon aria-hidden='true' />
          Open another room
        </SidebarItem>
      )}
      <details className='sidebar-tools'>
        <summary>Manage on this device</summary>
        <SidebarSection>
          <IdentityDropdown sidebar open={tools.identity} />
          <DeleteDropdown />
        </SidebarSection>
      </details>
    </RoomSidebar>
  );
};

export default SideBar;
