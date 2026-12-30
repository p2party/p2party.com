import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ArrowDownIcon } from "@heroicons/react/20/solid";

import {
  captureMessageReadingAnchor,
  restoreMessageReadingAnchor,
  isLayoutOnlyMessageScroll,
  isNearMessageBottom,
  type MessageReadingAnchor,
  type MessageScrollGeometry,
} from "../../pages/chatScroll";
import { LOGO_TIGHT } from "../../lib/logo";
import { markRoomRead, pageTitle, watchTranscript } from "../../lib/roomUnread";
import RoomComposer from "../MessageInput/RoomComposer";
import { RoomFileDrop } from "../MessageInput/FileButton";
import { Alert, AlertTitle, AlertDescription, AlertActions } from "../alert";
import { Button } from "../button";
import RoomStatusBar from "./RoomStatusBar";
import { RoomCallButtons, RoomCallPlayers } from "./RoomCall";
import { RoomName } from "./RoomName";

import type { ReactNode } from "react";
import type { RoomView } from "../../lib/roomView";

/**
 * Where a room's panels stand, above the conversation: its invitation while
 * its maker is alone, or what it asks of a visitor first. The area scrolls on
 * its own when a phone cannot show a panel whole.
 */
export const RoomPanelArea = ({ children }: { children: ReactNode }) => (
  <div className='max-h-[75%] min-h-0 overflow-y-auto overscroll-contain'>
    {children}
  </div>
);

/**
 * The room page: one layout for every kind of room. The header names the
 * room, says how it is doing and leaves it; notices sit under the header;
 * panels stand before the conversation; the transcript follows its newest
 * message unless the reader has scrolled away; the composer is last. What
 * fills it comes from a RoomView (lib/roomView).
 */
const Conversation = ({ view }: { view: RoomView }) => {
  const { composer } = view;
  const messageListRef = useRef<HTMLDivElement>(null);
  const messageContentRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const jumpingToUnread = useRef(false);
  const observedMessageGeometryRef = useRef<MessageScrollGeometry | null>(null);
  const resizeObserverOwnsGeometryRef = useRef(false);
  const readerScrollIntentUntilRef = useRef(0);
  const layoutCorrectionUntilRef = useRef(0);
  const readingAnchorRef = useRef<MessageReadingAnchor | null>(null);
  const [readingFrom, setReadingFrom] = useState<{
    key: string;
    count: number;
  } | null>(null);

  const scrollToMessageBottom = useCallback(() => {
    const messageList = messageListRef.current;
    if (!messageList) return;
    messageList.scrollTop = messageList.scrollHeight;
    stickToBottomRef.current = true;
    readingAnchorRef.current = null;
    observedMessageGeometryRef.current = {
      scrollHeight: messageList.scrollHeight,
      clientHeight: messageList.clientHeight,
      scrollTop: messageList.scrollTop,
    };
  }, []);

  // New messages follow the live edge only while the reader is already there.
  // Unlike scrollIntoView, this cannot scroll the page or jump a reader who is
  // looking at older history.
  useLayoutEffect(() => {
    if (stickToBottomRef.current) scrollToMessageBottom();
    else if (messageListRef.current)
      restoreMessageReadingAnchor(
        messageListRef.current,
        readingAnchorRef.current,
      );
  }, [view.messageCount, scrollToMessageBottom]);

  // A room or channel switch is explicit navigation, so enter the thread at
  // its live edge. Per-channel scroll restoration does not exist here; carrying
  // an unrelated numeric scrollTop across threads would be accidental state.
  useLayoutEffect(() => {
    stickToBottomRef.current = true;
    readerScrollIntentUntilRef.current = 0;
    scrollToMessageBottom();
  }, [view.key, scrollToMessageBottom]);

  // The shared viewport, status region and growing composer can all resize
  // history. Preserve its live edge or the visible row the reader chose.
  useEffect(() => {
    const messageList = messageListRef.current;
    if (!messageList || typeof ResizeObserver === "undefined") return;

    resizeObserverOwnsGeometryRef.current = true;
    observedMessageGeometryRef.current = {
      scrollHeight: messageList.scrollHeight,
      clientHeight: messageList.clientHeight,
      scrollTop: messageList.scrollTop,
    };
    const observer = new ResizeObserver(() => {
      layoutCorrectionUntilRef.current = performance.now() + 250;
      if (stickToBottomRef.current) scrollToMessageBottom();
      else restoreMessageReadingAnchor(messageList, readingAnchorRef.current);
      observedMessageGeometryRef.current = {
        scrollHeight: messageList.scrollHeight,
        clientHeight: messageList.clientHeight,
        scrollTop: messageList.scrollTop,
      };
    });
    observer.observe(messageList);
    if (messageContentRef.current) observer.observe(messageContentRef.current);
    return () => {
      observer.disconnect();
      resizeObserverOwnsGeometryRef.current = false;
      observedMessageGeometryRef.current = null;
    };
  }, [scrollToMessageBottom]);

  const handleMessageListScroll = useCallback(
    (event: React.UIEvent<HTMLDivElement>) => {
      const messageList = event.currentTarget;
      const previousGeometry = observedMessageGeometryRef.current;
      const currentGeometry = {
        scrollHeight: messageList.scrollHeight,
        clientHeight: messageList.clientHeight,
        scrollTop: messageList.scrollTop,
      };
      const hasReaderScrollIntent =
        performance.now() < readerScrollIntentUntilRef.current;

      // WebKit may restore the pre-resize scrollTop after ResizeObserver has
      // pinned a growing composer. That later event has unchanged extents.
      // Following latest ends on reader input, not a browser layout correction.
      if (
        stickToBottomRef.current &&
        !hasReaderScrollIntent &&
        performance.now() < layoutCorrectionUntilRef.current &&
        !isNearMessageBottom(currentGeometry, 1)
      ) {
        scrollToMessageBottom();
        return;
      }

      // Scroll anchoring changes scrollTop while async bubbles grow. This can
      // arrive before ResizeObserver and is not evidence the reader scrolled
      // away. Explicit input still wins when layout and reader movement overlap.
      if (
        resizeObserverOwnsGeometryRef.current &&
        previousGeometry &&
        isLayoutOnlyMessageScroll(
          previousGeometry,
          currentGeometry,
          hasReaderScrollIntent,
        )
      )
        return;

      stickToBottomRef.current = isNearMessageBottom(messageList);
      readingAnchorRef.current =
        !stickToBottomRef.current && messageContentRef.current
          ? captureMessageReadingAnchor(messageList, messageContentRef.current)
          : null;
      if (stickToBottomRef.current) setReadingFrom(null);
      else
        setReadingFrom((previous) =>
          previous?.key === view.key
            ? previous
            : { key: view.key, count: view.messageCount },
        );
      observedMessageGeometryRef.current = currentGeometry;
    },
    [scrollToMessageBottom, view.key, view.messageCount],
  );

  const markReaderScrollIntent = useCallback(() => {
    readerScrollIntentUntilRef.current = performance.now() + 250;
  }, []);

  useEffect(() => {
    const markSelectionIntent = () => {
      const selection = window.getSelection();
      if (
        selection &&
        !selection.isCollapsed &&
        messageListRef.current?.contains(selection.anchorNode)
      )
        markReaderScrollIntent();
    };
    document.addEventListener("selectionchange", markSelectionIntent);
    return () =>
      document.removeEventListener("selectionchange", markSelectionIntent);
  }, [markReaderScrollIntent]);

  useEffect(() => {
    pageTitle(view.tabTitle);
  }, [view.tabTitle]);

  const latest = !!composer && !view.showLatest;
  useLayoutEffect(
    () =>
      watchTranscript(
        () =>
          latest &&
          stickToBottomRef.current &&
          !messageListRef.current?.closest("[inert]"),
      ),
    [latest],
  );

  // The first unread row may be on an earlier page of history. Wait for
  // that page before scrolling, and leave the rest of the site in place.
  const revealUnread = useCallback(() => {
    const list = messageListRef.current;
    const first = list?.querySelector("[data-first-unread]");
    if (!list || !first) return;
    jumpingToUnread.current = false;
    markReaderScrollIntent();
    list.scrollTop +=
      first.getBoundingClientRect().top - list.getBoundingClientRect().top;
    list.focus({ preventScroll: true });
  }, [markReaderScrollIntent]);
  useLayoutEffect(() => {
    if (jumpingToUnread.current) revealUnread();
  }, [view.key, revealUnread]);

  // Sending is explicit navigation back to the live conversation. Pin before
  // the room's own record of the message appears, so the new send and the
  // composer shrinking after it cannot stay hidden below history.
  const followSend = useCallback(() => {
    setReadingFrom(null);
    readerScrollIntentUntilRef.current = 0;
    scrollToMessageBottom();
  }, [scrollToMessageBottom]);
  const sendText = composer?.sendText;
  const sendFiles = composer?.sendFiles;
  const onSend = useCallback(
    (text: string) => {
      followSend();
      return sendText ? sendText(text) : false;
    },
    [followSend, sendText],
  );
  const handleFiles = useCallback(
    (files: FileList) => {
      followSend();
      sendFiles?.(files);
    },
    [followSend, sendFiles],
  );

  const [leaving, setLeaving] = useState(false);
  const [saving, setSaving] = useState(false);
  const genericName = view.name === "Room" || view.name === "Your room";
  return (
    <RoomFileDrop
      handleFiles={
        composer?.sendFiles && composer.acceptsDrop !== false
          ? handleFiles
          : undefined
      }
      className='room-stage relative flex min-h-0 flex-1 flex-col overflow-hidden'
    >
      {/* Size the watermark from the stage so opening a panel or growing
          the composer leaves it in place. */}
      {LOGO_TIGHT && (
        <img
          className='room-watermark'
          src={LOGO_TIGHT}
          alt=''
          aria-hidden='true'
          draggable={false}
        />
      )}
      <div className='relative z-10 flex min-h-0 flex-1 flex-col'>
        {genericName && <h1 className='sr-only'>{view.name}</h1>}
        {view.name !== undefined &&
          (!genericName || view.status || view.calls) && (
            <RoomStatusBar
              status={view.status}
              controls={view.calls && <RoomCallButtons {...view.calls} />}
              onLeave={view.confirmLeave ? () => setLeaving(true) : view.leave}
              leaving={view.leaving}
            >
              {!genericName && <RoomName name={view.name} />}
            </RoomStatusBar>
          )}
        {leaving && view.confirmLeave && (
          <Alert open onClose={() => !saving && setLeaving(false)}>
            <AlertTitle>Close this room?</AlertTitle>
            <AlertDescription>
              {view.saveAndClose &&
                "Save and close lets anyone using this browser profile resume for up to 24 hours. "}
              Leave and clear deletes your local history and return key. Other
              members keep their copies.
              {composer?.transferring && " Your transfer will stop."}
              {!!composer?.draft?.snapshot().text &&
                " Your unsent draft will be lost."}
            </AlertDescription>
            <AlertActions>
              <Button plain disabled={saving} onClick={() => setLeaving(false)}>
                Stay in room
              </Button>
              <Button
                outline
                disabled={saving}
                onClick={() => {
                  setLeaving(false);
                  view.leave?.();
                }}
              >
                Leave and clear
              </Button>
              {view.saveAndClose && (
                <Button
                  color='orange'
                  disabled={saving}
                  onClick={async () => {
                    setSaving(true);
                    try {
                      await view.saveAndClose?.();
                    } finally {
                      setSaving(false);
                      setLeaving(false);
                    }
                  }}
                >
                  {saving ? "Saving…" : "Save and close"}
                </Button>
              )}
            </AlertActions>
          </Alert>
        )}
        {view.calls && <RoomCallPlayers {...view.calls} />}
        {view.panels}
        {view.unread && (
          <div className='room-unread-bar' aria-live='polite'>
            <button
              type='button'
              title='Jump to first unread message'
              onClick={() => {
                jumpingToUnread.current = true;
                view.unread?.showFirst();
                revealUnread();
              }}
            >
              {view.unread.count} unread{" "}
              {view.unread.count === 1 ? "message" : "messages"}
            </button>
            <button type='button' onClick={markRoomRead}>
              Mark as read
            </button>
          </div>
        )}

        {/* A notice overlays the conversation without resizing its scrollport. */}
        <div className='relative z-30 shrink-0'>
          <div
            role='region'
            aria-label='Room status'
            className='room-status pointer-events-none absolute inset-x-0 top-0 max-h-[30dvh] overflow-y-auto overscroll-contain empty:hidden'
          >
            {view.notices}
          </div>
        </div>

        {/* One scroll owner followed by one measured composer row. Keeping the
            empty list mounted preserves the same geometry before the first
            message instead of switching layout modes. */}
        <div className='room-transcript' data-empty={view.messageCount === 0}>
          <div
            ref={messageListRef}
            onScroll={handleMessageListScroll}
            onWheel={markReaderScrollIntent}
            onTouchMove={markReaderScrollIntent}
            onFocusCapture={(event) => {
              if (event.target !== event.currentTarget)
                markReaderScrollIntent();
            }}
            onPointerDown={(event) => {
              if (event.target === event.currentTarget)
                markReaderScrollIntent();
            }}
            onKeyDown={(event) => {
              if (
                [
                  "ArrowUp",
                  "ArrowDown",
                  "PageUp",
                  "PageDown",
                  "Home",
                  "End",
                  " ",
                  "Tab",
                ].includes(event.key)
              )
                markReaderScrollIntent();
            }}
            role='log'
            aria-label={view.messagesLabel}
            aria-live='polite'
            aria-relevant='additions text'
            tabIndex={0}
            className='relative h-full overflow-x-hidden overflow-y-auto overscroll-contain'
          >
            <div ref={messageContentRef} className='flow-root'>
              {view.messages}
            </div>
          </div>
          {readingFrom?.key === view.key &&
            readingFrom.count < view.messageCount && (
              <button
                type='button'
                className='absolute bottom-1 left-1/2 z-10 inline-flex min-h-11 -translate-x-1/2 cursor-pointer items-center gap-1.5 rounded-full bg-black px-4 text-sm font-medium whitespace-nowrap text-white shadow-md focus-visible:outline-2 dark:bg-white dark:text-black'
                onClick={() => {
                  view.showLatest?.();
                  followSend();
                  messageListRef.current?.focus({ preventScroll: true });
                }}
              >
                <ArrowDownIcon className='size-4' aria-hidden='true' />
                New messages
              </button>
            )}
        </div>

        {composer && (
          <RoomComposer
            draft={composer.draft}
            hasRecipients={composer.canSend}
            canQueue={composer.canQueue}
            allowDraftWhileWaiting={composer.allowDraft}
            maxLength={composer.maxLength}
            transferring={composer.transferring}
            handleFiles={composer.sendFiles ? handleFiles : undefined}
            onSend={onSend}
          />
        )}
      </div>
    </RoomFileDrop>
  );
};

export default function RoomPage({ view }: { view: RoomView }) {
  return view.entryPage ? (
    <div className='min-h-0 flex-1 overflow-y-auto'>{view.entryPage}</div>
  ) : (
    <Conversation view={view} />
  );
}
