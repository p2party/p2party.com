import { useState } from "react";

import {
  ArchiveBoxXMarkIcon,
  BookOpenIcon,
  Cog8ToothIcon,
} from "@heroicons/react/20/solid";

import { SidebarHeading, SidebarItem, SidebarSection } from "../sidebar";

import SettingsAlert from "../alerts/SettingsAlert";
import DiagnosticsAlert from "../alerts/DiagnosticsAlert";
import {
  IdentityBackupAlert,
  RestoreIdentityAlert,
} from "../alerts/DeferredIdentityAlerts";
import AddressBookAlert from "../alerts/AddressBookAlert";
import BlacklistAlert from "../alerts/BlacklistAlert";
import { ConnectionReport } from "../VolunteerControls";
import { RoomSidebar } from "../room/RoomMenu";
import SignalingDropdown from "./SignalingDropdown";
import IdentityDropdown from "./IdentityDropdown";
import DeleteDropdown from "./DeleteDropdown";

import { useRoom } from "../../hooks/useRoom";
import p2party from "../../protocol/sdk";

import type { RoomMenu } from "../../lib/roomMenu";

/**
 * The room's menu on p2party.com: the sidebar on a wide screen, the drawer
 * on a phone. `menu` says what the room on the page offers; Settings, this
 * device's tools and the server are the site's.
 */
const SideBar = ({ menu }: { menu: RoomMenu }) => {
  const { identityBackupIsAvailable } = useRoom({
    subscribeToMessages: false,
  });
  // A vendored build from before the identity backup API would show an entry
  // whose every button throws, so ask the build first.
  const canBackUpIdentity = identityBackupIsAvailable();

  const [showSettings, setShowSettings] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [showIdentityBackup, setShowIdentityBackup] = useState(false);
  const [showIdentityRestore, setShowIdentityRestore] = useState(false);
  const [showAddressBook, setShowAddressBook] = useState(false);
  const [showBlacklist, setShowBlacklist] = useState(false);

  return (
    // The logo that goes home and the account menu are in the site's header
    // above this, as on every other page.
    <RoomSidebar
      menu={menu}
      settings={
        <>
          <SidebarItem onClick={() => setShowSettings(true)}>
            <span className='flex min-w-0 items-center gap-3'>
              <Cog8ToothIcon className='size-9 lg:size-7' />
              <span className='min-w-0'>
                <span className='block truncate text-sm/5 font-medium text-zinc-100'>
                  Settings
                </span>
              </span>
            </span>
          </SidebarItem>
          <SettingsAlert isOpen={showSettings} setIsOpen={setShowSettings} />
        </>
      }
      footer={
        <>
          <SidebarSection>
            <details className='sidebar-connection-info'>
              <summary>Server</summary>
              {menu.keptByMembers ? (
                <ConnectionReport copyOnly />
              ) : (
                <>
                  <SignalingDropdown />
                  {menu.inRoom && (
                    <SidebarItem onClick={() => setShowDiagnostics(true)}>
                      Advanced diagnostics
                    </SidebarItem>
                  )}
                </>
              )}
              <SidebarHeading>
                Using p2party-js v{p2party.VERSION}
              </SidebarHeading>
            </details>
          </SidebarSection>
          <DiagnosticsAlert
            isOpen={showDiagnostics}
            setIsOpen={setShowDiagnostics}
          />
        </>
      }
    >
      <details className='sidebar-tools'>
        <summary>Manage on this device</summary>
        <SidebarSection>
          <SidebarItem onClick={() => setShowAddressBook(true)}>
            <span className='flex min-w-0 items-center gap-3'>
              <BookOpenIcon className='size-9 lg:size-7' />
              <span className='truncate text-sm/5 font-medium text-zinc-100'>
                Address Book
              </span>
            </span>
          </SidebarItem>
          <SidebarItem onClick={() => setShowBlacklist(true)}>
            <span className='flex min-w-0 items-center gap-3'>
              <ArchiveBoxXMarkIcon className='size-9 lg:size-7' />
              <span className='min-w-0'>
                <span className='block truncate text-sm/5 font-medium text-zinc-100'>
                  Blacklist
                </span>
              </span>
            </span>
          </SidebarItem>

          {canBackUpIdentity && (
            <IdentityDropdown
              setShowIdentityBackup={setShowIdentityBackup}
              setShowIdentityRestore={setShowIdentityRestore}
            />
          )}
          <DeleteDropdown />
        </SidebarSection>
      </details>
      {/* A menu unmounts its panel on selection. Mount dialogs alongside
          their triggers so closing a dialog cannot reopen it. */}
      <AddressBookAlert
        isOpen={showAddressBook}
        setIsOpen={setShowAddressBook}
      />
      <BlacklistAlert isOpen={showBlacklist} setIsOpen={setShowBlacklist} />
      {canBackUpIdentity && (
        <>
          <IdentityBackupAlert
            // Remounting on every open and close is what drops the recovery
            // phrase from memory even when something other than the dialog's
            // own buttons closes it.
            key={`backup-${String(showIdentityBackup)}`}
            isOpen={showIdentityBackup}
            setIsOpen={setShowIdentityBackup}
          />
          <RestoreIdentityAlert
            // Same reason as above: the phrase typed in here must not
            // outlive the panel, whoever closed it.
            key={`restore-${String(showIdentityRestore)}`}
            isOpen={showIdentityRestore}
            setIsOpen={setShowIdentityRestore}
          />
        </>
      )}
    </RoomSidebar>
  );
};

export default SideBar;
