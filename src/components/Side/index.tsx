import { sharedRoomName } from "../../protocol/roomUiKeys";
import { useState } from "react";

import {
  ArchiveBoxXMarkIcon,
  BookOpenIcon,
  Cog8ToothIcon,
  QrCodeIcon,
} from "@heroicons/react/20/solid";

import {
  Sidebar,
  SidebarBody,
  SidebarHeading,
  SidebarItem,
  SidebarSection,
  SidebarSpacer,
} from "../sidebar";

import SettingsAlert from "../alerts/SettingsAlert";
import DiagnosticsAlert from "../alerts/DiagnosticsAlert";
import IdentityBackupAlert from "../alerts/IdentityBackupAlert";
import RestoreIdentityAlert from "../alerts/RestoreIdentityAlert";
import AddressBookAlert from "../alerts/AddressBookAlert";
import BlacklistAlert from "../alerts/BlacklistAlert";
import QRCodeAlert from "../alerts/QRCodeAlert";
import SignalingDropdown from "./SignalingDropdown";
import PeerDropdown from "./PeerDropdown";
import IdentityDropdown from "./IdentityDropdown";
import DeleteDropdown from "./DeleteDropdown";

import { useRoom } from "../../hooks/useRoom";
import { absoluteRoomInviteUrl } from "../../protocol/roomAccess";
import p2party from "../../protocol/sdk";

export interface SideBarProps {
  roomUrl: string;
}

const SideBar = () => {
  const { roomUrl, roomPolicy, identityBackupIsAvailable } = useRoom({
    subscribeToMessages: false,
  });
  const inviteUrl = roomUrl ? absoluteRoomInviteUrl(roomUrl, roomPolicy) : "";
  // A vendored build from before the identity backup API would show an entry
  // whose every button throws, so ask the build first.
  const canBackUpIdentity = identityBackupIsAvailable();

  const [showSettings, setShowSettings] = useState(false);
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [showIdentityBackup, setShowIdentityBackup] = useState(false);
  const [showIdentityRestore, setShowIdentityRestore] = useState(false);
  const [showAddressBook, setShowAddressBook] = useState(false);
  const [showBlacklist, setShowBlacklist] = useState(false);
  const [showQRCode, setShowQRCode] = useState(false);

  return (
    <Sidebar>
      {/* The logo that goes home and the account menu are in the site's
          header above this, as on every other page. */}
      <SidebarBody>
        {roomUrl && <PeerDropdown />}

        {/* The room id and peer id used to sit here as two unlabelled icons
            with a dash, which told the user nothing. Both are shown, labelled,
            in the diagnostics panel. */}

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

        {roomUrl && (
          <>
            <SidebarItem onClick={() => setShowQRCode(true)}>
              <span className='flex min-w-0 items-center gap-3'>
                <QrCodeIcon className='size-9 lg:size-7' />
                <span className='min-w-0'>
                  <span className='block truncate text-sm/5 font-medium text-zinc-100'>
                    {sharedRoomName(roomUrl)
                      ? "Invite to room"
                      : "Show room QR code"}
                  </span>
                </span>
              </span>
            </SidebarItem>
            <QRCodeAlert
              room={roomUrl}
              inviteUrl={inviteUrl}
              roomPolicy={roomPolicy}
              isOpen={showQRCode}
              setIsOpen={setShowQRCode}
            />
          </>
        )}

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

        <SidebarSpacer />

        <SidebarSection>
          <details className='sidebar-connection-info'>
            <summary>Server details</summary>
            <SignalingDropdown />
            {roomUrl && (
              <SidebarItem onClick={() => setShowDiagnostics(true)}>
                Advanced diagnostics
              </SidebarItem>
            )}
            <SidebarHeading>Using p2party-js v{p2party.VERSION}</SidebarHeading>
          </details>
        </SidebarSection>
        <DiagnosticsAlert
          isOpen={showDiagnostics}
          setIsOpen={setShowDiagnostics}
        />
      </SidebarBody>
    </Sidebar>
  );
};

export default SideBar;
