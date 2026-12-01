import {
  useState,
  useRef,
  useId,
  useLayoutEffect,
  useCallback,
  memo,
} from "react";

import {
  ArrowsRightLeftIcon,
  PaperAirplaneIcon,
} from "@heroicons/react/24/solid";

import FileButton, { type AttachmentControlProps } from "./FileButton";
import MicrophoneButton from "./MicrophoneButton";
import { boundedComposerHeight, composerHeightLimit } from "./viewportGeometry";

import type { KeyboardEvent } from "react";

export interface RoomComposerProps {
  hasRecipients: boolean;
  handleFiles?: AttachmentControlProps["handleFiles"];
  onSend: (message: string) => boolean | Promise<boolean>;
  maxLength?: number;
  transferring?: boolean;
  relayNext?: boolean;
  onRelayChange?: (selected: boolean) => void;
  relayStatus?: string;
  relayReceipt?: string;
}

/** Why the box is disabled, in a few words. */
export const COMPOSER_WAITING = "Waiting for a guest…";

const RoomComposer = ({
  hasRecipients,
  handleFiles,
  onSend,
  maxLength,
  transferring,
  relayNext = false,
  onRelayChange,
  relayStatus,
  relayReceipt,
}: RoomComposerProps) => {
  const hint = useId();
  const [newMessage, setNewMessage] = useState("");

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const inputBarRef = useRef<HTMLDivElement>(null);
  const measuredDraft = useRef({
    value: "",
    width: -1,
    waiting: false,
    contentHeight: 0,
  });

  const sending = useRef(false);
  const canSend = hasRecipients && !relayStatus;
  const waiting = !hasRecipients && !relayStatus;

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
    if (!canSend || !newMessage.length || sending.current) return;
    sending.current = true;
    try {
      if (!(await onSend(newMessage))) return;
      setNewMessage((current) => (current === newMessage ? "" : current));
      requestAnimationFrame(() => {
        if (inputBarRef.current?.contains(document.activeElement))
          textareaRef.current?.focus({ preventScroll: true });
      });
    } finally {
      sending.current = false;
    }
  }, [canSend, newMessage, onSend]);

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

  const showTools = !waiting || !!newMessage || !!relayReceipt;
  return (
    <div ref={inputBarRef} className='chat-composer' data-waiting={waiting}>
      <div className='composer-frame'>
        <textarea
          ref={textareaRef}
          aria-label='Message'
          aria-describedby={hint}
          maxLength={maxLength}
          value={newMessage}
          disabled={!canSend}
          onChange={(event) => setNewMessage(event.target.value)}
          onKeyDown={handleKeyDown}
          rows={1}
          placeholder={waiting ? COMPOSER_WAITING : "Write a message…"}
        />
        <div className='composer-tools' data-collapsed={!showTools}>
          {handleFiles && (
            <>
              <FileButton
                handleFiles={handleFiles}
                disabled={!canSend || transferring}
              />
              <MicrophoneButton
                handleFiles={handleFiles}
                disabled={!canSend || transferring}
              />
            </>
          )}
          {onRelayChange && (!waiting || !!relayReceipt) && (
            <div className='composer-route'>
              <button
                type='button'
                aria-label='Relay once'
                title='Use TURN for this message only'
                aria-pressed={relayNext}
                disabled={!canSend}
                onClick={() => onRelayChange(!relayNext)}
              >
                <ArrowsRightLeftIcon aria-hidden='true' /> Relay once
              </button>
            </div>
          )}
          <button
            type='button'
            className='composer-send'
            onClick={handleSend}
            disabled={!canSend || newMessage.length === 0}
            aria-label='Send message'
            title='Send message'
          >
            <span className='composer-send-label'>Send</span>
            <PaperAirplaneIcon aria-hidden='true' />
          </button>
        </div>
      </div>
      <p className='composer-feedback' role='status'>
        {relayStatus ||
          relayReceipt ||
          (relayNext ? "This send will use TURN." : "")}
      </p>
      <p id={hint} className='sr-only'>
        {waiting
          ? COMPOSER_WAITING
          : "Press Enter to send. Press Shift+Enter for a new line."}
      </p>
    </div>
  );
};

export default memo(RoomComposer);
