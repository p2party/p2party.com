import {
  useState,
  useRef,
  useId,
  useLayoutEffect,
  useCallback,
  memo,
} from "react";

import { PaperAirplaneIcon } from "@heroicons/react/24/solid";

import FileButton, { type AttachmentControlProps } from "./FileButton";
import MicrophoneButton from "./MicrophoneButton";
import { boundedComposerHeight, composerHeightLimit } from "./viewportGeometry";

import type { KeyboardEvent } from "react";

export interface RoomComposerProps {
  hasRecipients: boolean;
  canQueue?: boolean;
  allowDraftWhileWaiting?: boolean;
  handleFiles?: AttachmentControlProps["handleFiles"];
  onSend: (message: string) => boolean | Promise<boolean>;
  maxLength?: number;
  transferring?: boolean;
}

/** Why the box is disabled, in a few words. */
export const COMPOSER_WAITING = "Waiting for a guest…";

const RoomComposer = ({
  hasRecipients,
  canQueue = false,
  allowDraftWhileWaiting = false,
  handleFiles,
  onSend,
  maxLength,
  transferring,
}: RoomComposerProps) => {
  const hint = useId();
  const [newMessage, setNewMessage] = useState("");
  const draft = useRef("");
  const [unconfirmed, setUnconfirmed] = useState<string[]>([]);
  const changeDraft = useCallback((value: string) => {
    draft.current = value;
    setNewMessage(value);
  }, []);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const inputBarRef = useRef<HTMLDivElement>(null);
  const measuredDraft = useRef({
    value: "",
    width: -1,
    waiting: false,
    contentHeight: 0,
  });

  const canSend = hasRecipients || canQueue;
  const queued = canQueue && !hasRecipients;
  const waiting = !canSend && !allowDraftWhileWaiting;

  // The room shell already accounts for the keyboard. Once the draft reaches
  // its share of that space, only the text scrolls.
  const resizeDraft = useCallback(() => {
    const input = textareaRef.current;
    if (!input) return;
    const available = input.closest("main")?.clientHeight ?? window.innerHeight;
    const width = input.clientWidth;
    const previous = measuredDraft.current;
    // During a keyboard animation only the available height changes. Keep
    // the measured line wrapping so the textarea never collapses for a frame.
    if (
      previous.width !== width ||
      previous.value !== input.value ||
      previous.waiting !== waiting
    ) {
      input.style.height = "auto";
      measuredDraft.current = {
        value: input.value,
        width,
        waiting,
        contentHeight: input.scrollHeight,
      };
    }
    const content = measuredDraft.current.contentHeight;
    const height = boundedComposerHeight(
      content,
      composerHeightLimit(available),
    );
    input.style.height = height + "px";
    input.style.overflowY = content > height ? "auto" : "hidden";
  }, [waiting]);
  useLayoutEffect(resizeDraft, [newMessage, resizeDraft]);
  useLayoutEffect(() => {
    const shell = inputBarRef.current?.closest("main");
    if (!shell) return;
    const observer = new ResizeObserver(resizeDraft);
    observer.observe(shell);
    return () => observer.disconnect();
  }, [resizeDraft]);

  const handleSend = useCallback(async () => {
    const text = draft.current;
    if (!canSend || !text.length) return;
    // Take this draft once, including when Enter and a click arrive together.
    // The transport snapshots its audience and orders outstanding deliveries.
    changeDraft("");
    textareaRef.current?.focus({ preventScroll: true });
    let accepted = false;
    try {
      accepted = await onSend(text);
    } catch {
      // Hand the original words back to the author for an explicit retry.
    } finally {
      if (!accepted) {
        if (!draft.current) changeDraft(text);
        else setUnconfirmed((previous) => [...previous, text]);
      }
    }
  }, [canSend, changeDraft, onSend]);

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

  const showTools = !waiting || !!newMessage;
  return (
    <div ref={inputBarRef} className='chat-composer' data-waiting={waiting}>
      <div className='composer-frame'>
        <textarea
          ref={textareaRef}
          aria-label='Message'
          aria-describedby={hint}
          maxLength={maxLength}
          value={newMessage}
          disabled={waiting}
          onChange={(event) => changeDraft(event.target.value)}
          onKeyDown={handleKeyDown}
          rows={1}
          placeholder={
            waiting
              ? COMPOSER_WAITING
              : queued
                ? "Write a message to queue…"
                : "Write a message…"
          }
        />
        <div className='composer-tools' data-collapsed={!showTools}>
          {handleFiles && (
            <>
              <FileButton
                handleFiles={handleFiles}
                disabled={!hasRecipients || transferring}
              />
              <MicrophoneButton
                handleFiles={handleFiles}
                disabled={!hasRecipients || transferring}
              />
            </>
          )}
          <button
            type='button'
            className='composer-send'
            onClick={handleSend}
            disabled={!canSend || newMessage.length === 0}
            aria-label={queued ? "Queue message" : "Send message"}
            title={
              queued
                ? "Queue for delivery when a member reconnects"
                : "Send message"
            }
          >
            <span className='composer-send-label'>
              {queued ? "Queue" : "Send"}
            </span>
            <PaperAirplaneIcon aria-hidden='true' />
          </button>
        </div>
      </div>
      {unconfirmed.length > 0 && (
        <details>
          <summary>
            Messages with unconfirmed delivery ({unconfirmed.length})
          </summary>
          {unconfirmed.map((text, index) => (
            <div key={index}>
              <p className='break-words whitespace-pre-wrap'>{text}</p>
              <button
                type='button'
                disabled={!!newMessage}
                onClick={() => {
                  if (draft.current) return;
                  changeDraft(text);
                  setUnconfirmed((items) =>
                    items.filter((_, i) => i !== index),
                  );
                  textareaRef.current?.focus();
                }}
              >
                Edit in composer
              </button>
            </div>
          ))}
        </details>
      )}
      <p id={hint} className='sr-only'>
        {waiting
          ? COMPOSER_WAITING
          : queued
            ? "Press Enter to queue. Your message will send when a member reconnects."
            : !canSend
              ? "You can write a draft while members connect."
              : "Press Enter to send. Press Shift+Enter for a new line."}
      </p>
    </div>
  );
};

export default memo(RoomComposer);
