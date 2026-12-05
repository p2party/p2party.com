import { useState } from "react";
import { QrCodeIcon } from "@heroicons/react/20/solid";

import Share from "../Nav/ShareDropdown";
import { Navbar, NavbarSection, NavbarSpacer } from "../navbar";
import { Sidebar, SidebarBody, SidebarItem, SidebarSpacer } from "../sidebar";
import { NavbarPeople, SidebarPeople } from "./RoomPeopleMenu";

import type { ReactNode } from "react";
import type { RoomMenu } from "../../lib/roomMenu";

/**
 * The room's menu, drawn twice from one description of the room
 * (lib/roomMenu): a toolbar on a phone, and the sidebar or drawer. Each
 * leaves room for what the page around the room adds, such as the site's
 * settings and this device's account tools.
 */

/** The room's toolbar on a phone: who is here and the invitation. */
export function RoomToolbar({
  menu,
  before,
  peopleItems,
  children,
}: {
  menu: RoomMenu;
  /** What comes first, such as New room where there is no room. */
  before?: ReactNode;
  /** More items for the people menu. */
  peopleItems?: ReactNode;
  children?: ReactNode;
}) {
  const [showInvite, setShowInvite] = useState(false);
  return (
    <Navbar className='min-w-0 overflow-x-auto'>
      <NavbarSpacer />
      <NavbarSection className='[--navbar-section-gap:0.25rem]'>
        {before}
        {menu.people && (
          <NavbarPeople people={menu.people}>{peopleItems}</NavbarPeople>
        )}
        {menu.invite && (
          <>
            <Share
              inviteUrl={menu.invite.shareUrl}
              setShowQRCode={setShowInvite}
            />
            {menu.invite.alert(showInvite, setShowInvite)}
          </>
        )}
        {children}
      </NavbarSection>
    </Navbar>
  );
}

/** The room's sidebar and drawer: who is here, settings, the invitation. */
export function RoomSidebar({
  menu,
  settings,
  children,
  footer,
}: {
  menu: RoomMenu;
  /** The settings entry, between the people and the invitation. */
  settings?: ReactNode;
  children?: ReactNode;
  /** What sits at the foot, such as the server and the connection report. */
  footer?: ReactNode;
}) {
  const [showInvite, setShowInvite] = useState(false);
  return (
    <Sidebar>
      <SidebarBody>
        {menu.people && <SidebarPeople people={menu.people} />}
        {settings}
        {menu.invite && (
          <>
            <SidebarItem onClick={() => setShowInvite(true)}>
              <span className='flex min-w-0 items-center gap-3'>
                <QrCodeIcon className='size-9 lg:size-7' />
                <span className='min-w-0'>
                  <span className='block truncate text-sm/5 font-medium text-zinc-100'>
                    {menu.invite.label}
                  </span>
                </span>
              </span>
            </SidebarItem>
            {menu.invite.alert(showInvite, setShowInvite)}
          </>
        )}
        {children}
        <SidebarSpacer />
        {footer}
      </SidebarBody>
    </Sidebar>
  );
}
