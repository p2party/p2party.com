import {
  ArrowUpOnSquareIcon,
  QrCodeIcon,
  ShareIcon,
} from "@heroicons/react/20/solid";

import { NavbarItem } from "../navbar";
import {
  Dropdown,
  DropdownButton,
  DropdownLabel,
  DropdownMenu,
  DropdownItem,
} from "../dropdown";

import type { FC, Dispatch, SetStateAction } from "react";

export interface ShareProps {
  /** A link the device's share sheet can take. Without one, the invitation
   * opens in its dialog. */
  inviteUrl?: string;
  label?: string;
  setShowQRCode: Dispatch<SetStateAction<boolean>>;
}

const Share: FC<ShareProps> = ({
  inviteUrl,
  label = "Invite people to this room",
  setShowQRCode,
}) => {
  const shareData: ShareData = {
    title: "p2party room",
    text: "Join my p2party room.",
    url: inviteUrl,
  };

  const handleShare = async () => {
    try {
      await navigator.share(shareData);
    } catch (error) {
      console.error(error);
    }
  };

  // @ts-expect-error navigator.share may not be defined
  if (navigator.share && inviteUrl) {
    return (
      <Dropdown>
        <DropdownButton as={NavbarItem} aria-label={label} title={label}>
          <ShareIcon />
        </DropdownButton>

        <DropdownMenu className='min-w-64' anchor='bottom start'>
          <DropdownItem onClick={handleShare}>
            <ArrowUpOnSquareIcon />
            <DropdownLabel>Share</DropdownLabel>
          </DropdownItem>

          <DropdownItem onClick={() => setShowQRCode(true)}>
            <QrCodeIcon />
            <DropdownLabel>Show QR code</DropdownLabel>
          </DropdownItem>
        </DropdownMenu>
      </Dropdown>
    );
  } else {
    return (
      <NavbarItem
        aria-label={label}
        title={label}
        onClick={() => setShowQRCode(true)}
      >
        <QrCodeIcon />
      </NavbarItem>
    );
  }
};

export default Share;
