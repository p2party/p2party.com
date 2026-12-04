import { useEffect, useRef, useState } from "react";
import { VOLUNTEER_MAX_TEXT_BYTES } from "../lib/volunteerLimits";
import type { GroupChatMessage } from "../lib/privateGroupChatHistory";

import RoomComposer from "./MessageInput/RoomComposer";
import { RoomFileDrop } from "./MessageInput/FileButton";
import { FileCard } from "./custom/MessageBubble";
import {
  displayFileName,
  openableMimeType,
  roomAudioType,
  useRoomFileActions,
} from "../lib/roomAttachment";

type Attachment = NonNullable<GroupChatMessage["attachment"]>;
function GroupAttachment({
  attachment,
  mine,
}: {
  attachment: Attachment;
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
    <div className='w-fit max-w-full'>
      <button
        type='button'
        className='block max-w-full text-left'
        aria-label={"Download " + name}
        onClick={() => void download()}
      >
        <FileCard
          filename={name}
          extension={name.includes(".") ? name.split(".").pop()! : ""}
          size={file.size}
          percentage={100}
          tone={mine ? "own" : "peer"}
          subtitle='Download'
        />
      </button>
      {audio && (
        <audio
          aria-label={"Play " + name}
          ref={player}
          controls
          preload='none'
          className='mt-1 max-w-full'
        />
      )}
      {((mime && open && !audio) || saveAs) && (
        <details className='mt-1 text-sm'>
          <summary className='cursor-pointer'>File options</summary>
          <div className='flex flex-wrap gap-3'>
            {mime && open && !audio && (
              <button type='button' className='vol-secondary' onClick={open}>
                Open file
              </button>
            )}
            {saveAs && (
              <button type='button' className='vol-secondary' onClick={saveAs}>
                Save as…
              </button>
            )}
          </div>
        </details>
      )}
      {error && <p role='alert'>{error}</p>}
    </div>
  );
}

export const GROUP_HISTORY_LIMIT = 100;

function WaitingFor({ names }: { names?: readonly string[] }) {
  if (!names?.length) return null;
  if (names.length === 1)
    return (
      <small className='vol-note block break-words'>
        Waiting for <bdi>{names[0]}</bdi>
      </small>
    );
  return (
    <details className='vol-note text-sm'>
      <summary>Waiting for {names.length} members</summary>
      <ul className='max-h-24 overflow-y-auto'>
        {names.map((name) => (
          <li key={name}>
            <bdi>{name}</bdi>
          </li>
        ))}
      </ul>
    </details>
  );
}

type HistoryControls = {
  start: number;
  end: number;
  total: number;
  earlier?: () => void;
  newer?: () => void;
  latest?: () => void;
};

export default function PrivateGroupMessages({
  messages,
  send,
  canSend = true,
  delivery,
  allowDraftWhileWaiting = false,
  maxBytes = VOLUNTEER_MAX_TEXT_BYTES,
  history,
  sendFile,
  receiving,
  fileWaiting,
}: {
  messages: readonly GroupChatMessage[];
  send: (text: string) => Promise<void>;
  canSend?: boolean;
  delivery?: ReadonlyMap<string, readonly string[]>;
  fileWaiting?: readonly string[];
  allowDraftWhileWaiting?: boolean;
  maxBytes?: number;
  history?: HistoryControls;
  sendFile?: (
    file: File,
    signal: AbortSignal,
    confirmed: (bytes: number) => void,
  ) => Promise<void>;
  receiving?: readonly string[];
}) {
  const transfer = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState("");
  useEffect(
    () => () => {
      transfer.current?.abort();
      transfer.current = null;
    },
    [],
  );
  const [error, setError] = useState("");
  const list = useRef<HTMLUListElement>(null);
  const followLatest = useRef(true);
  const browsing = Boolean(history?.latest);
  useEffect(() => {
    if (!list.current) return;
    if (browsing) list.current.scrollTop = 0;
    else if (followLatest.current)
      list.current.scrollTop = list.current.scrollHeight;
  }, [messages, browsing]);
  useEffect(() => {
    const node = list.current;
    if (!node || browsing) return;
    const observer = new ResizeObserver(() => {
      if (followLatest.current) node.scrollTop = node.scrollHeight;
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [browsing]);
  const submit = async (draft: string) => {
    const message = draft.trim();
    if (!canSend || !message) return false;
    if (new TextEncoder().encode(message).length > maxBytes) {
      setError("This message is too long. Split it into shorter messages.");
      return false;
    }
    setError("");
    try {
      await send(message);
      return true;
    } catch {
      setError("Delivery could not be confirmed. Check the group connection.");
      return false;
    }
  };
  const sendFiles = async (selected: FileList) => {
    if (!sendFile || transfer.current || !canSend) return;
    const controller = new AbortController();
    transfer.current = controller;
    setError("");
    let name = "";
    try {
      for (const file of Array.from(selected)) {
        controller.signal.throwIfAborted();
        name = displayFileName(file.name);
        if (!file.size) throw Error("Empty files cannot be sent.");
        setProgress("Preparing " + name + "…");
        await sendFile(file, controller.signal, (bytes) =>
          setProgress(
            "Sending " +
              name +
              " · " +
              Math.floor((100 * bytes) / file.size) +
              "%",
          ),
        );
      }
    } catch (cause) {
      if (transfer.current === controller)
        setError(
          controller.signal.aborted
            ? "Stopped sending " + name + "."
            : name +
                " · " +
                (cause instanceof Error
                  ? cause.message
                  : "Delivery could not be confirmed."),
        );
    } finally {
      if (transfer.current === controller) {
        transfer.current = null;
        setProgress("");
      }
    }
  };
  return (
    <RoomFileDrop
      as='section'
      label='Group conversation'
      className='group-conversation relative'
      handleFiles={sendFile && canSend && !progress ? sendFiles : undefined}
    >
      {history && (
        <nav
          aria-label='Message history'
          className='flex flex-wrap items-center gap-x-4 gap-y-1'
        >
          {history.earlier && (
            <button
              className='vol-secondary'
              type='button'
              onClick={history.earlier}
            >
              Show earlier messages
            </button>
          )}
          <span className='vol-note'>
            {history.start + 1}–{history.end} of {history.total}
          </span>
          {history.newer && (
            <button
              className='vol-secondary'
              type='button'
              onClick={history.newer}
            >
              Show newer messages
            </button>
          )}
          {history.latest && (
            <button
              className='vol-secondary'
              type='button'
              onClick={() => {
                followLatest.current = true;
                history.latest?.();
              }}
            >
              Latest messages
            </button>
          )}
        </nav>
      )}
      <ul
        className='vol-messages'
        ref={list}
        aria-label='Group messages'
        aria-live={browsing ? "off" : "polite"}
        onScroll={(event) => {
          const node = event.currentTarget;
          followLatest.current =
            node.scrollHeight - node.clientHeight - node.scrollTop < 24;
        }}
      >
        {messages.map((message) => (
          <li key={message.id}>
            <strong>
              {message.sender}
              {message.mine ? " · You" : ""}
            </strong>{" "}
            {message.attachment ? (
              <GroupAttachment
                attachment={message.attachment}
                mine={message.mine}
              />
            ) : (
              message.text
            )}
            {message.mine && message.transferId && (
              <WaitingFor names={delivery?.get(message.transferId)} />
            )}
          </li>
        ))}
      </ul>
      {receiving?.map((status) => (
        <p role='status' key={status} className='vol-note'>
          {status}
        </p>
      ))}
      {progress && (
        <p role='status' className='vol-note'>
          {progress}{" "}
          <button
            type='button'
            className='vol-secondary'
            onClick={() => transfer.current?.abort()}
          >
            Cancel transfer
          </button>
        </p>
      )}
      <WaitingFor names={fileWaiting} />
      <RoomComposer
        hasRecipients={canSend}
        allowDraftWhileWaiting={allowDraftWhileWaiting}
        onSend={submit}
        maxLength={maxBytes}
        transferring={!!progress}
        handleFiles={sendFile ? sendFiles : undefined}
      />
      {error && (
        <p className='vol-error' role='alert'>
          {error}
        </p>
      )}
    </RoomFileDrop>
  );
}
