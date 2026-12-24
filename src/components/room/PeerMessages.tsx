import { useEffect, useRef } from "react";
import { StopIcon } from "@heroicons/react/24/solid";

import { DeliveryCaption, type DeliverySummary } from "../custom/MessageBubble";
import { DropdownItem } from "../dropdown";
import {
  FileMenuItems,
  MessageBody,
  MessageRow,
  TextMenuItems,
} from "./MessageRow";
import {
  displayFileName,
  formatBytes,
  openableMimeType,
  roomAudioType,
  sizeNote,
  useRoomFileActions,
} from "../../lib/roomAttachment";

import type { GroupChatMessage } from "@p2party/rooms";
import type { FileProgress, RoomMessage } from "../../hooks/usePeerRoomSession";

/**
 * The transcript of a room kept by its members. Its messages live in this
 * tab's memory, so each row is drawn from the message itself; the row, the
 * bubble, the file card and the delivery caption are the room page's own.
 */

const extensionOf = (name: string) =>
  name.includes(".") ? (name.split(".").pop() ?? "") : "";

const DELIVERED: DeliverySummary = {
  tone: "good",
  label: "Delivered",
  detail: [],
  cancellable: false,
  ticks: 2,
};

/** Two ticks once the room has the message; green once everyone confirmed. */
const waitingSummary = (
  waiting: readonly string[],
  queued: boolean,
  stored: boolean,
): DeliverySummary => ({
  tone: "pending",
  label: stored ? "Stored for pickup" : queued ? "Queued" : "Sending",
  detail: waiting.length > 1 ? waiting.map((name) => name + " · waiting") : [],
  cancellable: false,
  ticks: 2,
});

function Attachment({
  attachment,
  mine,
}: {
  attachment: NonNullable<GroupChatMessage["attachment"]>;
  mine: boolean;
}) {
  const { file, mimeType } = attachment;
  const name = displayFileName(file.name);
  const mime = openableMimeType(mimeType);
  const audio = roomAudioType(mime, name);
  const { download, open, saveAs, error } = useRoomFileActions(name, () =>
    file.slice(0, file.size, mime ?? "application/octet-stream"),
  );
  const player = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const element = player.current;
    if (!audio || !element) return;
    const objectUrl = URL.createObjectURL(file.slice(0, file.size, audio));
    element.src = objectUrl;
    return () => {
      element.removeAttribute("src");
      URL.revokeObjectURL(objectUrl);
    };
  }, [audio, file]);
  return (
    <>
      <MessageBody
        own={mine}
        file={{
          name,
          extension: extensionOf(name),
          size: file.size,
          percentage: 100,
        }}
        subtitle={
          <DeliveryCaption
            summary={mine ? DELIVERED : undefined}
            surface={mine ? "own" : "peer"}
            align={mine ? "left" : "right"}
            note={formatBytes(file.size)}
          />
        }
        error={error}
      >
        <FileMenuItems
          open={mime && !audio ? open : undefined}
          download={download}
          saveAs={saveAs}
        />
      </MessageBody>
      {audio && (
        <audio
          aria-label={"Play " + name}
          ref={player}
          controls
          preload='none'
          className='mt-1 max-w-full'
        />
      )}
    </>
  );
}

const utf8 = new TextEncoder();

/** One message of the room's history. */
export function PeerMessageRow({
  message,
  firstUnread,
  unread,
  waiting,
  queued = false,
  stored = false,
  unconfirmed = false,
}: {
  message: RoomMessage;
  firstUnread?: boolean;
  unread?: boolean;
  /** Members who have not confirmed a text this tab sent. */
  waiting?: readonly string[];
  queued?: boolean;
  stored?: boolean;
  unconfirmed?: boolean;
}) {
  const { mine, from, sender, text, attachment, time, transferId } = message;
  const size = sizeNote(utf8.encode(text).length);
  return (
    <MessageRow
      own={mine}
      peerId={from}
      sender={sender}
      time={time}
      firstUnread={firstUnread}
      unread={unread}
    >
      {attachment ? (
        <Attachment attachment={attachment} mine={mine} />
      ) : (
        <MessageBody
          own={mine}
          text={text}
          subtitle={
            // Ticks are the sender's claim; a received text states its size.
            <DeliveryCaption
              summary={
                mine && transferId
                  ? waiting?.length
                    ? waitingSummary(waiting, queued, stored)
                    : unconfirmed
                      ? {
                          tone: "warn",
                          label: "Unconfirmed",
                          detail: ["A member left before confirming delivery."],
                          cancellable: false,
                          ticks: 1,
                        }
                      : DELIVERED
                  : undefined
              }
              surface={mine ? "own" : "peer"}
              align={mine ? "left" : "right"}
              note={
                mine && waiting?.length === 1
                  ? "Waiting for " + waiting[0] + " · " + size
                  : size
              }
            />
          }
        >
          <TextMenuItems text={text} />
        </MessageBody>
      )}
    </MessageRow>
  );
}

/** A file on its way in, or one this tab is sending. */
export function FileProgressRow({
  file,
  own,
  peerId,
  sender,
  waiting = [],
  onCancel,
}: {
  file: FileProgress;
  own: boolean;
  /** Who is sending it, and the name they chose. */
  peerId: string;
  sender?: string;
  /** Members who have not confirmed a file this tab is sending. */
  waiting?: readonly string[];
  onCancel?: () => void;
}) {
  const percent = file.percent ?? 0;
  const summary: DeliverySummary = {
    tone: "pending",
    label: !own ? "Receiving" : file.percent === null ? "Preparing" : "Sending",
    detail: waiting.map((name) => name + " · waiting"),
    cancellable: !!onCancel,
    ticks: own ? (file.percent === null ? 1 : 2) : 0,
  };
  return (
    <MessageRow own={own} peerId={peerId} sender={sender}>
      <MessageBody
        own={own}
        file={{
          name: file.name,
          extension: extensionOf(file.name),
          size: file.size,
          percentage: percent,
          progress: percent,
        }}
        subtitle={
          <DeliveryCaption
            summary={summary}
            surface={own ? "own" : "peer"}
            align={own ? "left" : "right"}
            note={formatBytes(file.size)}
            onCancel={onCancel}
          />
        }
      >
        {onCancel && (
          <DropdownItem onClick={onCancel}>
            <StopIcon />
            Cancel
          </DropdownItem>
        )}
      </MessageBody>
    </MessageRow>
  );
}

/**
 * The transcript keeps a hundred messages on the page. A longer history is
 * read a page at a time, and new messages wait at "Latest messages".
 */
export function TranscriptPager({
  start,
  end,
  total,
  earlier,
  newer,
  latest,
}: {
  start: number;
  end: number;
  total: number;
  earlier?: () => void;
  newer?: () => void;
  latest?: () => void;
}) {
  const control = "cursor-pointer underline underline-offset-2";
  return (
    <nav
      aria-label='Message history'
      className='flex flex-wrap items-center justify-center gap-x-4 gap-y-1 py-2 text-xs text-zinc-600 dark:text-zinc-300'
    >
      {earlier && (
        <button className={control} type='button' onClick={earlier}>
          Show earlier messages
        </button>
      )}
      <span>
        {start + 1}–{end} of {total}
      </span>
      {newer && (
        <button className={control} type='button' onClick={newer}>
          Show newer messages
        </button>
      )}
      {latest && (
        <button className={control} type='button' onClick={latest}>
          Latest messages
        </button>
      )}
    </nav>
  );
}
