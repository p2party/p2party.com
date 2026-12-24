import { ArrowDownOnSquareIcon } from "@heroicons/react/24/solid";
import {
  ArrowTopRightOnSquareIcon,
  ClipboardIcon,
} from "@heroicons/react/20/solid";

import { Avatar } from "../avatar";
import { FileCard, MessageBubble } from "../custom/MessageBubble";
import { Text } from "../text";
import {
  Dropdown,
  DropdownButton,
  DropdownItem,
  DropdownLabel,
  DropdownMenu,
} from "../dropdown";
import {
  openPeerMessageUrl,
  peerMessageUrl,
} from "../../protocol/peerMessageUrl";
import { shortPeerId } from "../../lib/roomPeople";

import type { ReactNode } from "react";

/** A sender's mark: the last two characters of their identity. */
const SenderAvatar = ({ peerId }: { peerId: string }) => (
  <Avatar
    initials={peerId.slice(-2)}
    className='w-7 shrink-0 rounded-full sm:w-9'
  />
);

/**
 * One message in a room's transcript: who sent it, the bubble or file card,
 * and when. Yours sit on the right.
 */
export function MessageRow({
  own,
  peerId,
  sender = shortPeerId(peerId),
  time,
  firstUnread,
  unread,
  children,
}: {
  own: boolean;
  /** Who sent it. */
  peerId: string;
  /** The name they chose. */
  sender?: string;
  /** When the message was sent or arrived. Absent when the room kept none. */
  time?: number;
  firstUnread?: boolean;
  unread?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      data-first-unread={firstUnread || undefined}
      className={`message-row mb-3 flex items-end gap-2 sm:mb-4 ${
        own ? "justify-end" : "justify-start"
      }`}
    >
      {!own && (
        <div className='shrink-0 self-center'>
          <SenderAvatar peerId={peerId} />
        </div>
      )}

      <div className='flex max-w-[85%] min-w-0 flex-col md:max-w-[75%]'>
        <span
          className={`mb-0.5 text-[11px] font-medium tracking-wide text-zinc-500 dark:text-zinc-300 ${
            own ? "mr-1 text-right" : "ml-1 text-left"
          }`}
        >
          <bdi>{sender}</bdi>
          {unread && (
            <span className='ml-2 font-bold text-orange-800 dark:text-orange-300'>
              Unread
            </span>
          )}
        </span>

        {children}

        {/* Time only. Sizes and delivery sit inside the bubble, where they
            belong to the message instead of stacking lines under it. */}
        {time !== undefined && (
          <span
            className={`mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-300 ${
              own ? "mr-1 text-right" : "ml-1 text-left"
            }`}
          >
            {new Date(time).toLocaleString()}
          </span>
        )}
      </div>

      {own && (
        <div className='shrink-0 self-center'>
          <SenderAvatar peerId={peerId} />
        </div>
      )}
    </div>
  );
}

/**
 * What a message says: a text bubble or a file card, with the menu that opens
 * from it. The menu's items are the room's to give (copy, download, delete).
 *
 * A file is a card rather than a bubble: it carries a badge, a size and a
 * fill bar, which a plain bubble has nowhere to put. It takes the same
 * orange-for-sent colouring, so a file reads as one more thing you said.
 */
export function MessageBody({
  own,
  text,
  file,
  subtitle,
  error,
  children,
}: {
  own: boolean;
  /** A text message's words. One web address alone is shown as a link. */
  text?: string;
  /** A file message's card. */
  file?: {
    name: string;
    extension: string;
    size?: number;
    /** 0-100 received or stored. */
    percentage: number;
    /** 0-100 sent, when that differs from what is stored here. */
    progress?: number;
  };
  /** Delivery and byte figures, drawn inside the bubble. */
  subtitle?: ReactNode;
  /** Why a file action failed. */
  error?: string;
  /** The menu's items. Without any, the message opens no menu. */
  children?: ReactNode;
}) {
  const link = text !== undefined && peerMessageUrl(text) !== undefined;
  const edge = `my-1 ${own ? "ml-3 lg:ml-0" : "mr-3 lg:mr-0"} md:max-w-lg`;

  // Written as JSX rather than a wrapper component defined here: a component
  // created during render is a new type on every render, so React would
  // unmount and remount the whole message, losing the open menu and any
  // selection.
  const content = (
    <>
      {text !== undefined && !link && (
        <Text
          className={`text-left tracking-wide wrap-break-word whitespace-pre-line ${own ? "font-medium text-white" : "font-normal text-zinc-950 dark:text-white"} text-pretty wrap-break-word text-clip hyphens-auto antialiased select-text`}
        >
          {text}
        </Text>
      )}

      {link && (
        <Text
          className={`text-left font-semibold tracking-wide text-pretty wrap-break-word break-all text-clip hyphens-auto whitespace-normal text-sky-700 underline decoration-sky-400 antialiased select-text dark:font-normal dark:text-sky-400`}
        >
          {text}
        </Text>
      )}

      {file && (
        <FileCard
          filename={file.name}
          extension={file.extension}
          size={file.size}
          percentage={file.percentage}
          progress={file.progress}
          tone={own ? "own" : "peer"}
          subtitle={subtitle}
          showSize={false}
        />
      )}
    </>
  );
  const body = (
    <>
      {children ? (
        <Dropdown>
          <DropdownButton
            plain
            className='size-fit max-w-full cursor-pointer p-0!'
          >
            {content}
          </DropdownButton>
          <DropdownMenu
            className='min-w-64'
            anchor={!own ? "bottom start" : "bottom end"}
          >
            {children}
          </DropdownMenu>
        </Dropdown>
      ) : (
        content
      )}

      {error && (
        <p
          role='alert'
          className='mt-1 border-2 border-red-700 bg-red-50 px-2 py-1 font-mono text-xs text-red-800 dark:bg-red-950 dark:text-red-300'
        >
          {error}
        </p>
      )}
    </>
  );

  return file ? (
    <div className={edge}>{body}</div>
  ) : (
    <MessageBubble
      tone={own ? "own" : "peer"}
      className={edge}
      subtitle={subtitle}
    >
      {body}
    </MessageBubble>
  );
}

/** The menu items every text message has: open its link, copy its words. */
export function TextMenuItems({ text }: { text: string }) {
  const url = peerMessageUrl(text);
  return (
    <>
      {url && (
        <DropdownItem onClick={() => openPeerMessageUrl(url)}>
          <ArrowTopRightOnSquareIcon />
          <DropdownLabel>Open URL in a new tab</DropdownLabel>
        </DropdownItem>
      )}
      <DropdownItem onClick={() => navigator.clipboard.writeText(text)}>
        <ClipboardIcon />
        <DropdownLabel>Copy text</DropdownLabel>
      </DropdownItem>
    </>
  );
}

/** The menu items every arrived file has, from useRoomFileActions. */
export function FileMenuItems({
  open,
  download,
  saveAs,
}: {
  open?: () => void;
  download: () => void;
  saveAs?: () => void;
}) {
  return (
    <>
      {open && (
        <DropdownItem onClick={open}>
          <ArrowTopRightOnSquareIcon />
          <DropdownLabel>Open file</DropdownLabel>
        </DropdownItem>
      )}
      <DropdownItem onClick={download}>
        <ArrowDownOnSquareIcon />
        <DropdownLabel>Download file</DropdownLabel>
      </DropdownItem>
      {saveAs && (
        <DropdownItem onClick={saveAs}>
          <ArrowDownOnSquareIcon />
          <DropdownLabel>Save as…</DropdownLabel>
        </DropdownItem>
      )}
    </>
  );
}
