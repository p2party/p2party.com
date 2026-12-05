import { deliveryKey } from "../../protocol/roomUiStorage";
import { isLocalMessage } from "../../protocol/messageIdentity";

import { useSelector } from "react-redux";
import p2party from "../../protocol/sdk";
import { useRoomFileActions } from "../../lib/roomAttachment";

import { FileMenuItems, MessageBody, TextMenuItems } from "../room/MessageRow";
import { DropdownLabel, DropdownItem } from "../dropdown";
import { StopIcon, TrashIcon } from "@heroicons/react/24/solid";

import type { ReactNode } from "react";
import type { Message, FileExtension } from "p2party";

export interface MessageDropdownProps {
  message: Message;
  roomId: string;
  roomTag?: string;
  msg: string;
  msgSize: number;
  msgFilename: string;
  msgCategory: string;
  // msgLoadingText: string;
  msgPercentage: number;
  msgExtension: FileExtension;
  /** Delivery + byte figures, rendered inside the bubble. */
  subtitle?: ReactNode;
  /** Outbound progress, which the receive-side percentage cannot express. */
  sendProgress?: number;
}

const MessageDropdown = ({
  message,
  roomId,
  roomTag,
  msg,
  msgSize,
  msgFilename,
  msgCategory,
  // msgLoadingText,
  msgExtension,
  msgPercentage,
  subtitle,
  sendProgress,
}: MessageDropdownProps) => {
  const localPublicKey = useSelector(p2party.keyPairSelector).publicKey;
  const own = isLocalMessage(message, localPublicKey);

  // Materialize the file only on user action (not on render). For a big file
  // this streams the IndexedDB chunks to a disk-backed OPFS File in the worker.
  /**
   * Returns the reassembled file, or throws with a reason the user can act
   * on. readMessage yields a string (not a Blob) for a text message and for
   * a transfer that has not finished arriving.
   */
  const materializeFile = async (): Promise<Blob> => {
    const m = await p2party.readMessage(
      message.merkleRootHex,
      message.sha512Hex,
    );
    if (m.message instanceof Blob) return m.message;
    if (m.percentage < 100)
      throw new Error(
        `This file is still arriving (${String(Math.floor(m.percentage))}%). Try again once it completes.`,
      );
    throw new Error("This message has no file attached.");
  };

  const {
    open,
    download,
    saveAs,
    error: fileError,
  } = useRoomFileActions(msgFilename, materializeFile);

  const isFile = msgCategory !== p2party.MessageCategory.Text;

  return (
    <MessageBody
      own={own}
      text={isFile ? undefined : msg}
      file={
        isFile
          ? {
              name: msgFilename,
              extension: msgExtension,
              size: msgSize,
              percentage: msgPercentage,
              progress: sendProgress,
            }
          : undefined
      }
      subtitle={subtitle}
      error={fileError}
    >
      {msgPercentage === 100 && !isFile && <TextMenuItems text={msg} />}

      {msgPercentage === 100 && isFile && (
        <FileMenuItems open={open} download={download} saveAs={saveAs} />
      )}

      {msgPercentage < 100 && (
        <DropdownItem
          onClick={async () =>
            await p2party.cancelMessage(
              roomId,
              message.channelLabel,
              message.merkleRootHex || undefined,
              message.sha512Hex,
              message.transferId,
            )
          }
        >
          <StopIcon />
          Cancel
        </DropdownItem>
      )}

      <DropdownItem
        onClick={async () => {
          await p2party.deleteMessage(
            roomId,
            message.merkleRootHex || undefined,
            message.sha512Hex,
          );
          if (roomTag && message.transferId)
            localStorage.removeItem(deliveryKey(roomTag, message.transferId));
        }}
      >
        <TrashIcon />
        <DropdownLabel>Delete</DropdownLabel>
      </DropdownItem>

      {/* The privacy machinery this app markets, per message: how many
          uniform cells actually arrived, how many carried real bytes, and
          how many resend rounds it took. Receiver-side counters are absent
          on messages you sent. */}
      {message.chunksReceivedTotal !== undefined && (
        // col-span-full is load-bearing: the menu is a five-column grid, and
        // without a span this footer sits in column one and stretches it to
        // the width of "641 cells received · 641 real · 0 cover" -- which
        // pushed every icon to the far left edge and every label to the far
        // right, with a canyon between them.
        <div className='col-span-full border-t-2 border-zinc-950/15 px-3.5 pt-2 pb-1 font-mono text-[11px] leading-relaxed text-zinc-500 sm:px-3 dark:border-white/15 dark:text-zinc-400'>
          <div>
            {message.chunksReceivedTotal} cells received ·{" "}
            {message.chunksReceivedReal ?? 0} real ·{" "}
            {message.chunksReceivedTotal - (message.chunksReceivedReal ?? 0)}{" "}
            cover
          </div>
          {(message.retransmits ?? 0) > 0 && (
            <div>{message.retransmits} resend rounds</div>
          )}
          {/* OPFS is origin-private: the browser holds these bytes on disk
              for this site alone, and there is no path outside the browser
              to point anyone at. Saying where it is not is more useful than
              implying a location that does not exist. */}
          {isFile && (
            <div>in private browser storage · Save as… to keep a copy</div>
          )}
        </div>
      )}
    </MessageBody>
  );
};

export default MessageDropdown;
