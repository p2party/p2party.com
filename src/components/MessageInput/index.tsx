import { useState, useRef, useLayoutEffect, useCallback, memo } from "react";

import { Textarea } from "../textarea";
// import { Input } from "../input";
import { Button } from "../button";

import {
  ArrowsRightLeftIcon,
  PaperAirplaneIcon,
} from "@heroicons/react/24/solid";

import FileButton from "./FileButton";
import MicrophoneButton from "./MicrophoneButton";
import { boundedComposerHeight, composerHeightLimit } from "./viewportGeometry";

import { useRoom } from "../../hooks/useRoom";

import type { KeyboardEvent } from "react";

export interface MessageInputProps {
  handleFiles: (files: FileList) => void;
  onSend: (
    message: string | File,
    channel: string,
  ) => boolean | Promise<boolean>;
  relayNext?: boolean;
  onRelayChange?: (selected: boolean) => void;
  relayStatus?: string;
  relayReceipt?: string;
}

/** Why the box is disabled, in a few words. */
export const COMPOSER_WAITING =
  "You can send messages once someone else is in the room.";

const MessageInput = ({
  handleFiles,
  onSend,
  relayNext = false,
  onRelayChange,
  relayStatus,
  relayReceipt,
}: MessageInputProps) => {
  const { channels, selectedChannel } = useRoom({
    subscribeToMessages: false,
  });

  const [newMessage, setNewMessage] = useState("");

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const inputBarRef = useRef<HTMLDivElement>(null);

  // The shell owns keyboard avoidance. Only the draft scrolls once it uses
  // a quarter of the available height; never reserve a second keyboard inset.
  useLayoutEffect(() => {
    const textarea = textareaRef.current;
    const shell = inputBarRef.current?.closest("main");
    if (!textarea) return;
    const resize = () => {
      textarea.style.height = "auto";
      const contentHeight = textarea.scrollHeight + 2;
      const availableHeight = shell?.clientHeight ?? window.innerHeight;
      const height = boundedComposerHeight(
        contentHeight,
        composerHeightLimit(availableHeight),
      );
      textarea.style.height = `${height}px`;
      textarea.style.overflowY = contentHeight > height ? "auto" : "hidden";
    };
    resize();
    const observer = new ResizeObserver(resize);
    if (shell) observer.observe(shell);
    return () => observer.disconnect();
  }, [newMessage, channels.length]);

  const handleSend = useCallback(async () => {
    if (newMessage.length === 0) return;
    if (!(await onSend(newMessage, selectedChannel))) return;
    setNewMessage("");

    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      requestAnimationFrame(() => textareaRef.current?.focus());
    }
  }, [newMessage, onSend, selectedChannel]);

  const handleKeyDown = useCallback(
    (e: KeyboardEvent<HTMLTextAreaElement>) => {
      // Chat convention: Enter sends, Shift+Enter starts a new line. Ctrl/Cmd
      // +Enter keeps working for anyone used to it. Never send mid-composition
      // — an IME candidate selection also fires Enter.
      if (e.key !== "Enter") return;
      if (e.nativeEvent.isComposing) return;
      if (e.shiftKey) return;
      e.preventDefault();
      handleSend();
    },
    [handleSend],
  );

  // The box is always there, so a new room has somewhere to type; until a
  // secure channel to someone exists there is nowhere to send to, and the box
  // says so rather than vanishing.
  const canSend = channels.length > 0 && !relayStatus;

  return (
    <div
      ref={inputBarRef}
      className='relative z-50 w-full shrink-0 border-t-2 border-zinc-950 bg-white px-2 py-1 sm:px-4 sm:py-2 lg:px-14 dark:border-zinc-200 dark:bg-black'
    >
      {onRelayChange && (
        <div className='composer-route'>
          <button
            type='button'
            aria-pressed={relayNext}
            disabled={Boolean(relayStatus)}
            onClick={() => onRelayChange(!relayNext)}
            aria-describedby={relayNext ? "composer-relay-hint" : undefined}
          >
            <ArrowsRightLeftIcon aria-hidden='true' />
            Relay this message
          </button>
          {relayNext && !relayStatus && (
            <span id='composer-relay-hint'>
              Send once through TURN. Applies to text, files or a voice note.
            </span>
          )}
          <span role='status'>{relayStatus || relayReceipt}</span>
        </div>
      )}
      {!canSend && !relayStatus && (
        <p
          id='message-input-waiting'
          className='px-1 pb-1 text-sm text-zinc-600 dark:text-zinc-300'
        >
          {COMPOSER_WAITING}
        </p>
      )}
      <div className='flex max-w-full items-end gap-1.5'>
        <FileButton handleFiles={handleFiles} disabled={!canSend} />

        <MicrophoneButton handleFiles={handleFiles} disabled={!canSend} />

        <Textarea
          ref={textareaRef}
          value={newMessage}
          disabled={!canSend}
          onChange={(e) => setNewMessage(e.target.value)}
          onKeyDown={(e) => handleKeyDown(e)}
          placeholder='Type your message…'
          aria-label='Message'
          aria-describedby={
            canSend || relayStatus
              ? "message-input-hint"
              : "message-input-waiting message-input-hint"
          }
          resizable={false}
          style={{ fontSize: "max(16px, 1em)" }}
          className='shadow-brutal-sm min-w-0 flex-1 overflow-hidden rounded-none border-2 border-zinc-950 font-medium dark:border-zinc-200'
          rows={1}
        />
        <Button
          onClick={handleSend}
          color='orange'
          disabled={!canSend || newMessage.length === 0}
          aria-label='Send message'
          title='Send message'
          className='shadow-brutal-sm shrink-0 cursor-pointer rounded-none border-2 border-zinc-950 dark:border-zinc-200'
        >
          <PaperAirplaneIcon />
        </Button>
      </div>
      <p id='message-input-hint' className='sr-only'>
        Press Enter to send. Press Shift+Enter for a new line.
      </p>
    </div>
  );
};

export default memo(MessageInput);
