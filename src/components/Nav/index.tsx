import { sharedRoomName } from "../../protocol/roomUiKeys";
import { useState } from "react";
import {
  ChartBarSquareIcon,
  Cog8ToothIcon,
  PlusIcon,
} from "@heroicons/react/20/solid";

import { Navbar, NavbarItem, NavbarSection, NavbarSpacer } from "../navbar";

import CoverStatusPill from "../custom/CoverStatusPill";
import SettingsAlert from "../alerts/SettingsAlert";
import QRCodeAlert from "../alerts/QRCodeAlert";
import AddressBookAlert from "../alerts/AddressBookAlert";
import BlacklistAlert from "../alerts/BlacklistAlert";
import DiagnosticsAlert from "../alerts/DiagnosticsAlert";
import IdentityBackupAlert from "../alerts/IdentityBackupAlert";
import RestoreIdentityAlert from "../alerts/RestoreIdentityAlert";
import RoomSetupAlert from "../RoomSetupAlert";
import PeerDropdown from "./PeerDropdown";
import Share from "./ShareDropdown";
import IdentityDropdown from "./IdentityDropdown";
import DeleteDropdown from "./DeleteDropdown";

import { useRoom } from "../../hooks/useRoom";
import { absoluteRoomInviteUrl } from "../../protocol/roomAccess";

export interface NavBarProps {
  roomUrl: string;
}

const NavBar = ({ roomUrl }: NavBarProps) => {
  const { roomPolicy, identityBackupIsAvailable } = useRoom({
    subscribeToMessages: false,
  });
  const inviteUrl =
    roomUrl.length > 0 ? absoluteRoomInviteUrl(roomUrl, roomPolicy) : "";
  // A vendored build from before the identity backup API would show a menu
  // whose every item throws, so ask the build first.
  const canBackUpIdentity = identityBackupIsAvailable();

  const [showSettings, setShowSettings] = useState(false);
  const [showAddressBook, setShowAddressBook] = useState(false);
  const [showBlacklist, setShowBlacklist] = useState(false);
  const [showQRCode, setShowQRCode] = useState(false);
  const [showRoomSetup, setShowRoomSetup] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [showIdentityBackup, setShowIdentityBackup] = useState(false);
  const [showIdentityRestore, setShowIdentityRestore] = useState(false);

  return (
    <Navbar className='min-w-0 overflow-x-auto'>
      <NavbarSpacer />

      {/* <ConnectButtonNavigation roomUrl={roomUrl ?? ""} /> */}

      <NavbarSection className='[--navbar-section-gap:0.25rem]'>
        {roomUrl.length === 0 && (
          <NavbarItem
            aria-label='New room'
            title='New room'
            onClick={() => setShowRoomSetup(true)}
          >
            <PlusIcon />
          </NavbarItem>
        )}

        {roomUrl.length > 0 && (
          <>
            <CoverStatusPill />
            <PeerDropdown
              setAddressBookIsOpen={setShowAddressBook}
              setBlacklistIsOpen={setShowBlacklist}
            />
            <AddressBookAlert
              isOpen={showAddressBook}
              setIsOpen={setShowAddressBook}
            />
            <BlacklistAlert
              isOpen={showBlacklist}
              setIsOpen={setShowBlacklist}
            />

            <Share
              named={!!sharedRoomName(roomUrl)}
              inviteUrl={inviteUrl}
              setShowQRCode={setShowQRCode}
            />
            <QRCodeAlert
              room={roomUrl}
              inviteUrl={inviteUrl}
              roomPolicy={roomPolicy}
              isOpen={showQRCode}
              setIsOpen={setShowQRCode}
            />
          </>
        )}

        {roomUrl.length > 0 && (
          <NavbarItem
            aria-label='Advanced diagnostics'
            title='Advanced diagnostics'
            onClick={() => setShowDiagnostics(true)}
          >
            <ChartBarSquareIcon />
            <DiagnosticsAlert
              isOpen={showDiagnostics}
              setIsOpen={setShowDiagnostics}
            />
          </NavbarItem>
        )}

        <NavbarItem
          aria-label='Settings'
          title='Settings'
          onClick={() => setShowSettings(true)}
        >
          <Cog8ToothIcon />
          <SettingsAlert isOpen={showSettings} setIsOpen={setShowSettings} />
        </NavbarItem>

        {/* The same menu the sidebar carries, worded the same. This bar is the
            phone's chrome and losing a phone is the reason a recovery phrase
            exists, so it is reachable here without opening the drawer first.
            It sits beside the delete menu rather than inside it: that one is
            destruction, and the item that hands a lost identity back does not
            belong one tap away from the item that destroys it.

            The dialogs are mounted out here: a Headless UI menu unmounts its
            panel as it closes and would take an open dialog with it. */}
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
        <RoomSetupAlert isOpen={showRoomSetup} setIsOpen={setShowRoomSetup} />
      </NavbarSection>
    </Navbar>
  );
};

export default NavBar;
