import { useState } from "react";
import {
  ArchiveBoxXMarkIcon,
  BookOpenIcon,
  ChartBarSquareIcon,
  Cog8ToothIcon,
  PlusIcon,
} from "@heroicons/react/20/solid";

import { DropdownItem } from "../dropdown";
import { NavbarItem } from "../navbar";
import { RoomToolbar } from "../room/RoomMenu";

import CoverStatusPill from "../custom/CoverStatusPill";
import SettingsAlert from "../alerts/SettingsAlert";
import AddressBookAlert from "../alerts/AddressBookAlert";
import BlacklistAlert from "../alerts/BlacklistAlert";
import DiagnosticsAlert from "../alerts/DiagnosticsAlert";
import {
  IdentityBackupAlert,
  RestoreIdentityAlert,
} from "../alerts/DeferredIdentityAlerts";
import RoomSetupAlert from "../RoomSetupAlert";
import IdentityDropdown from "./IdentityDropdown";
import DeleteDropdown from "./DeleteDropdown";

import { useRoom } from "../../hooks/useRoom";

import type { RoomMenu } from "../../lib/roomMenu";

/**
 * The room's toolbar on a phone, on p2party.com. `menu` says what the room
 * on the page offers; the tools after it are the ones the drawer also holds.
 */
const NavBar = ({ menu }: { menu: RoomMenu }) => {
  const { identityBackupIsAvailable } = useRoom({
    subscribeToMessages: false,
  });
  // A vendored build from before the identity backup API would show a menu
  // whose every item throws, so ask the build first.
  const canBackUpIdentity = identityBackupIsAvailable();
  const serverRoom = menu.inRoom && !menu.keptByMembers;
  const waitingForGuest = menu.people?.count === 1;

  const [showSettings, setShowSettings] = useState(false);
  const [showAddressBook, setShowAddressBook] = useState(false);
  const [showBlacklist, setShowBlacklist] = useState(false);
  const [showRoomSetup, setShowRoomSetup] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [showIdentityBackup, setShowIdentityBackup] = useState(false);
  const [showIdentityRestore, setShowIdentityRestore] = useState(false);

  return (
    <RoomToolbar
      menu={menu}
      before={
        menu.inRoom ? (
          serverRoom && <CoverStatusPill />
        ) : (
          <NavbarItem
            aria-label='New room'
            title='New room'
            onClick={() => setShowRoomSetup(true)}
          >
            <PlusIcon />
          </NavbarItem>
        )
      }
      peopleItems={
        serverRoom && (
          <>
            <DropdownItem onClick={() => setShowAddressBook(true)}>
              <BookOpenIcon />
              Show address book
            </DropdownItem>
            <DropdownItem onClick={() => setShowBlacklist(true)}>
              <ArchiveBoxXMarkIcon />
              Show blacklist
            </DropdownItem>
          </>
        )
      }
    >
      <AddressBookAlert
        isOpen={showAddressBook}
        setIsOpen={setShowAddressBook}
      />
      <BlacklistAlert isOpen={showBlacklist} setIsOpen={setShowBlacklist} />
      <div className={waitingForGuest ? "hidden" : "contents"}>
        {serverRoom && (
          <NavbarItem
            aria-label='Advanced diagnostics'
            title='Advanced diagnostics'
            onClick={() => setShowDiagnostics(true)}
          >
            <ChartBarSquareIcon />
          </NavbarItem>
        )}

        <NavbarItem
          aria-label='Settings'
          title='Settings'
          onClick={() => setShowSettings(true)}
        >
          <Cog8ToothIcon />
        </NavbarItem>

        {/* The drawer also offers these actions while a room waits for a
            guest. Dialogs outlive the menu panel that opens them. */}
        {canBackUpIdentity && (
          <>
            <IdentityDropdown
              setShowIdentityBackup={setShowIdentityBackup}
              setShowIdentityRestore={setShowIdentityRestore}
            />
            <IdentityBackupAlert
              // Remounting on every open and close is what drops the recovery
              // phrase from memory even when something other than the
              // dialog's own buttons closes it.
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

        <DeleteDropdown />
      </div>
      <DiagnosticsAlert
        isOpen={showDiagnostics}
        setIsOpen={setShowDiagnostics}
      />
      <SettingsAlert isOpen={showSettings} setIsOpen={setShowSettings} />
      <RoomSetupAlert isOpen={showRoomSetup} setIsOpen={setShowRoomSetup} />
    </RoomToolbar>
  );
};

export default NavBar;
