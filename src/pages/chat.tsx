"use client";

import { NamedRoomInvitation } from "../components/room/NamedRoomInvitation";
import { sharedRoomName } from "../protocol/roomUiKeys";

import {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useCallback,
  useMemo,
} from "react";

import p2party from "../protocol/sdk";
import { relayOnly } from "../lib/roomConnection";
import { useRoomInvite } from "../hooks/useRoomInvite";
import { useRoom } from "../hooks/useRoom";
import HandshakeStatusBanner from "../components/custom/HandshakeStatusBanner";
import PendingTransfers from "../components/custom/PendingTransfers";
import { guardReceiptAfterPurge } from "../protocol/roomUiStorage";
import { unresolvedHandshakeFailures } from "../protocol/handshakeFailures";
import {
  captureMessageReadingAnchor,
  restoreMessageReadingAnchor,
  isLayoutOnlyMessageScroll,
  isNearMessageBottom,
  type MessageReadingAnchor,
  type MessageScrollGeometry,
} from "./chatScroll";

import type { SendMessageResult, MessageTransferHandle } from "../protocol/v4";
import {
  applyRetry,
  settledTransfer,
  saveDelivery,
  readUnconfirmedDelivery,
  updateTransferHistory,
  type TrackedTransfer,
} from "../protocol/delivery";

import { tryRoomUiTag } from "../protocol/roomUiKeys";
import { absoluteRoomInviteUrl } from "../protocol/roomAccess";
import { useJoinRoom } from "../hooks/useJoinRoom";
import { useSignalingRecovery } from "../hooks/useSignalingRecovery";
import { serverHost } from "../lib/serverNotice";
import { roomStatus } from "../lib/roomStatus";
import { roomTitle } from "../lib/roomPeople";
import RoomStatusBar from "../components/room/RoomStatusBar";
// Not lazy: it must appear the moment the room decides to show it, and a chunk
// still loading then would leave the status area blank.
import ServerUnreachable from "../components/room/ServerUnreachable";

// Not lazy either: each is small, and as separate chunks they arrived in two
// more round trips after the room had hydrated.
import { LOGO_TIGHT } from "../lib/logo";
import MessageItem from "../components/MessageItem";
import MessageInput from "../components/MessageInput";
import { RoomName } from "../components/room/RoomName";
import { RoomConnectionChoice } from "../components/RoomConnectionChoice";
import InvitePanel from "../components/room/InvitePanel";
import NotJoined from "../components/room/NotJoined";

const deliveryResultFrom = (error: unknown): SendMessageResult | undefined => {
  if (!error || typeof error !== "object" || !("result" in error))
    return undefined;
  return (error as { result?: SendMessageResult }).result;
};

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : "Message transfer failed";

const ChatPage = () => {
  const {
    messages,
    peers,
    signalingServerConnectionState,
    selectedChannel,
    sendMessage,
    connectToSignalingServer,
    connect: connectRoom,
    disconnectFromRoom,
    disconnectFromSignalingServer,
    roomUrl,
    roomId,
    roomPolicy,
    handshakeStatusByPeer,
    signalingServerUrl,
    reachablePeers,
    // purgeRoom,
  } = useRoom();

  // A failed handshake is reported by its own banner; showing "waiting for
  // peers" alongside it would contradict the real state. This has to ask the
  // same question the banner asks, or a failure the banner has decided is
  // stale still suppresses "waiting for peers" and the room says nothing at
  // all.
  const hasHandshakeFailure =
    unresolvedHandshakeFailures(handshakeStatusByPeer, peers).length > 0;

  // The visitor pressed Cancel in the join dialog: say so, and offer the way
  // back in, instead of a badge about the signaling server.
  const {
    wasDismissed: declinedToJoin,
    isOpen: joinDialogOpen,
    needsAnswer,
    join,
    leave,
  } = useJoinRoom();
  const notJoined =
    roomUrl !== undefined &&
    declinedToJoin &&
    !signalingServerConnectionState.isConnected &&
    !signalingServerConnectionState.isEstablishingConnection;

  // Joined: the visitor has not declined, nothing is waiting on an answer, and
  // the room is being connected. While that is so and the server cannot be
  // reached, the room says so within seconds and keeps retrying.
  const joined =
    roomUrl !== undefined && !declinedToJoin && !joinDialogOpen && !needsAnswer;
  const recovery = useSignalingRecovery({
    roomUrl,
    wanted: joined,
    connected: signalingServerConnectionState.isConnected,
    establishing: signalingServerConnectionState.isEstablishingConnection,
    connect: connectToSignalingServer,
    disconnect: disconnectFromSignalingServer,
  });

  // What the room says about itself, and the separate control that leaves.
  const failures = unresolvedHandshakeFailures(handshakeStatusByPeer, peers);
  const connectingPeers = Math.max(
    0,
    peers.length - reachablePeers.length - failures.length,
  );
  const status = roomStatus({
    joined,
    connected: signalingServerConnectionState.isConnected,
    verified: signalingServerConnectionState.isVerified,
    unreachable: recovery.view.visible,
    reachable: reachablePeers.length,
    connecting: connectingPeers,
    failed: failures.length > 0,
  });
  const [isDragging, setIsDragging] = useState(false);
  const [transfers, setTransfers] = useState<TrackedTransfer[]>([]);
  const recentTransfers = useRef<TrackedTransfer[]>([]);
  const roomTag = useMemo(() => roomUrl && tryRoomUiTag(roomUrl), [roomUrl]);
  const recordTransfer = useCallback((row: TrackedTransfer) => {
    recentTransfers.current = updateTransferHistory(
      recentTransfers.current,
      row,
    );
    setTransfers(recentTransfers.current);
  }, []);
  const [sendError, setSendError] = useState("");

  const messageListRef = useRef<HTMLDivElement>(null);
  const messageContentRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const observedMessageGeometryRef = useRef<MessageScrollGeometry | null>(null);
  const resizeObserverOwnsGeometryRef = useRef(false);
  const readerScrollIntentUntilRef = useRef(0);
  const layoutCorrectionUntilRef = useRef(0);
  const readingAnchorRef = useRef<MessageReadingAnchor | null>(null);
  const [relayNext, setRelayNext] = useState(false);
  const [relayStatus, setRelayStatus] = useState("");
  const [relayReceipt, setRelayReceipt] = useState("");
  const relayOperation = useRef<AbortController | undefined>(undefined);
  useEffect(
    () => () => {
      relayOperation.current?.abort();
    },
    [],
  );
  const leaveRoom = useCallback(() => {
    relayOperation.current?.abort();
    relayOperation.current = undefined;
    setRelayStatus("");
    void leave().catch((error: unknown) => {
      console.error("Could not leave the room cleanly", error);
    });
  }, [leave]);

  const liveHandles = useRef(new Map<string, MessageTransferHandle>());
  const cancelledTransfersRef = useRef(new Set<string>());

  // const handleUnload = () => {
  //   let connected = localStorage.getItem("connected-rooms") ?? "";
  //   if (connected.indexOf(roomId) > -1) {
  //     connected = connected.replace(roomId, "");
  //   }
  //   connected = connected.replace(",,", ",");
  //   if (connected[0] === ",") connected = connected.slice(1);
  //
  //   localStorage.setItem("connected-rooms", connected);
  //   console.log(connected);
  // }
  //
  // window.addEventListener("popstate", handleUnload);
  //
  // return () => {
  //   window.removeEventListener("popstate", handleUnload);
  // }

  // useEffect(() => {
  //   let connected = localStorage.getItem("connected-rooms");
  //   if (!connected) {
  //     connected = "";
  //   } else if (connected[0] === ",") {
  //     connected = connected.slice(1);
  //   }
  //
  //   if (roomId.length > 0 && connected.indexOf(roomId) === -1) {
  //     connected += roomId + ",";
  //     localStorage.setItem("connected-rooms", connected);
  //   }
  // }, [roomId]);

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
  }, [messages.length, scrollToMessageBottom]);

  // A room or channel switch is explicit navigation, so enter the thread at
  // its live edge. Per-channel scroll restoration does not exist here; carrying
  // an unrelated numeric scrollTop across threads would be accidental state.
  useLayoutEffect(() => {
    stickToBottomRef.current = true;
    readerScrollIntentUntilRef.current = 0;
    scrollToMessageBottom();
  }, [roomId, selectedChannel, scrollToMessageBottom]);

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
      observedMessageGeometryRef.current = currentGeometry;
    },
    [scrollToMessageBottom],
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

  // Counted as the room's menus count people: someone alone is "Only you".
  useEffect(() => {
    document.title = roomTitle(reachablePeers.length, connectingPeers);
  }, [reachablePeers.length, connectingPeers]);

  const selectedMessages = useMemo(
    () =>
      messages.filter((message) => message.channelLabel === selectedChannel),
    [messages, selectedChannel],
  );

  // Alone in a room with nothing in it yet: the room's first job is to be
  // shared, so the link is the page rather than a menu item.
  const isAloneInEmptyRoom =
    roomUrl !== undefined &&
    signalingServerConnectionState.isConnected &&
    signalingServerConnectionState.isVerified &&
    peers.length === 0 &&
    !hasHandshakeFailure &&
    selectedMessages.length === 0;
  const inviteUrl = useMemo(
    () =>
      isAloneInEmptyRoom && roomUrl
        ? absoluteRoomInviteUrl(roomUrl, roomPolicy)
        : "",
    [isAloneInEmptyRoom, roomUrl, roomPolicy],
  );

  const handleDragEnter = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    // dragleave also fires when moving between children; ignore those.
    if (event.currentTarget.contains(event.relatedTarget as Node | null))
      return;
    setIsDragging(false);
  };

  const handleDragOver = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    // A drop ends the drag: without this the overlay stays up forever.
    setIsDragging(false);
    const files = event.dataTransfer.files;
    if (files) {
      handleFiles(files);
    }
  };

  const startTransfer = useCallback(
    (
      payload: string | File,
      channel: string,
      recipients?: readonly string[],
    ): MessageTransferHandle | undefined => {
      setSendError("");
      let handle: MessageTransferHandle;
      try {
        handle = sendMessage(payload, channel, recipients);
      } catch (error) {
        setSendError(errorText(error));
        return undefined;
      }

      // Sending is explicit navigation back to the live conversation. Pin
      // before the SDK's async message record/bubble appears so the new send
      // and subsequent composer shrink cannot remain hidden below history.
      readerScrollIntentUntilRef.current = 0;
      scrollToMessageBottom();

      const label =
        typeof payload === "string"
          ? payload.length > 36
            ? `${payload.slice(0, 36)}…`
            : payload
          : payload.name;
      const transferId = handle.transferId;
      const mayReport = guardReceiptAfterPurge(roomTag);
      liveHandles.current.set(transferId, handle);
      recordTransfer({ transferId, label, status: "preparing" });
      const finish = (
        result: SendMessageResult | undefined,
        error?: string,
      ) => {
        liveHandles.current.delete(transferId);
        const cancelled = cancelledTransfersRef.current.delete(transferId);
        if (!mayReport()) return;
        const row = settledTransfer(
          transferId,
          label,
          result,
          error,
          cancelled,
        );
        if (
          !saveDelivery(roomTag, row) &&
          (row.status === "failed" || row.status === "partial")
        )
          setSendError(
            "This browser could not save the delivery status. It is visible in this tab for the 128 most recent sends.",
          );
        recordTransfer(row);
      };
      void handle.done.then(
        (result) =>
          finish(
            result,
            result === undefined
              ? "The transfer ended without a delivery result."
              : undefined,
          ),
        (error) => finish(deliveryResultFrom(error), errorText(error)),
      );

      return handle;
    },
    [sendMessage, scrollToMessageBottom, roomTag, recordTransfer],
  );

  const sendFromComposer = useCallback(
    async (payloads: (string | File)[], channel: string): Promise<boolean> => {
      if (!payloads.length || relayOperation.current) return false;
      setRelayReceipt("");
      if (!relayNext)
        return payloads
          .map((data) => startTransfer(data, channel))
          .every(Boolean);
      if (!roomId || !roomUrl) return false;
      const operation = new AbortController();
      relayOperation.current = operation;
      const active = () => !operation.signal.aborted;
      let switched = false;
      try {
        setSendError("");
        const recipients = p2party.channelRecipients(roomId, channel);
        if (!recipients.length)
          throw new Error(
            "Wait for someone to connect before sending through a relay.",
          );
        const ready = () => {
          const relayed = new Set(
            p2party.channelRecipients(roomId, channel, true),
          );
          return recipients.every((key) => relayed.has(key));
        };
        if (!ready()) {
          const room = p2party
            .roomSelector(p2party.store.getState())
            .find((r) => r.id === roomId);
          const hasTurnServer = room?.rtcConfig.iceServers?.some(({ urls }) =>
            (Array.isArray(urls) ? urls : [urls]).some((url) =>
              /^turns?:/iu.test(url),
            ),
          );
          if (!hasTurnServer)
            throw new Error(
              "This room has no TURN relay. Your message was not sent.",
            );
          const ownKey = p2party.keyPairSelector(
            p2party.store.getState(),
          ).publicKey;
          const receiving = room?.messages.some(
            (message) =>
              message.fromPeerPublicKey !== ownKey &&
              message.savedSize < message.totalSize,
          );
          if (
            receiving ||
            liveHandles.current.size ||
            (await p2party.listPendingMessages(roomId)).length
          )
            throw new Error(
              "Finish or cancel the current transfers before switching this room to a relay.",
            );
          if (!active()) return false;
          setRelayStatus("Connecting through TURN…");
          switched = true;
          await disconnectFromRoom(roomId, false);
          if (!active()) return false;
          await connectRoom(roomUrl, true);
          const deadline = Date.now() + 20000;
          while (active() && !ready() && Date.now() < deadline)
            await new Promise<void>((resolve) => setTimeout(resolve, 100));
          if (!active()) return false;
          if (!ready())
            throw new Error(
              "Could not reach everyone through TURN. Your message was not sent. You can try again.",
            );
        }
        if (!active()) return false;
        setRelayStatus("Sending through TURN…");
        const handles = payloads.map((data) =>
          startTransfer(data, channel, recipients),
        );
        const results = await Promise.allSettled(
          handles.map((handle) => handle?.done),
        );
        const delivered = results.every(
          (r) =>
            r.status === "fulfilled" &&
            r.value &&
            r.value.outcomes.filter((peer) => peer.status === "delivered")
              .length === recipients.length,
        );
        const submitted =
          results.some((r) =>
            r.status === "fulfilled"
              ? Boolean(r.value)
              : Boolean(deliveryResultFrom(r.reason)),
          ) ||
          (await p2party.listPendingMessages(roomId)).some((row) =>
            handles.some((handle) => handle?.transferId === row.transferId),
          );
        if (active()) {
          if (submitted) setRelayNext(false);
          if (delivered) {
            setRelayReceipt("Delivered through TURN.");
          } else
            setSendError(
              submitted
                ? "Delivery was incomplete. Check the transfer below before retrying. Remaining recipients can only receive it through TURN."
                : "Relay delivery failed. Check pending transfers before trying again.",
            );
        }
        return submitted;
      } catch (error) {
        if (active()) setSendError(errorText(error));
        return false;
      } finally {
        if (switched && active()) {
          try {
            setRelayStatus("Returning to the room connection…");
            await disconnectFromRoom(roomId, false);
            if (active()) await connectRoom(roomUrl, relayOnly());
          } catch {
            if (active())
              setSendError(
                "Open Connection and reconnect to resume using this room.",
              );
          }
        }
        if (active()) {
          relayOperation.current = undefined;
          setRelayStatus("");
        }
      }
    },
    [
      relayNext,
      roomId,
      roomUrl,
      startTransfer,
      disconnectFromRoom,
      connectRoom,
    ],
  );

  const handleFiles = useCallback(
    (files: FileList) => {
      void sendFromComposer(Array.from(files), selectedChannel);
    },
    [selectedChannel, sendFromComposer],
  );

  const cancelTransfer = useCallback(
    (transferId: string) => {
      const handle = liveHandles.current.get(transferId);
      if (!handle) return;
      const previous = recentTransfers.current.find(
        (row) => row.transferId === transferId,
      );
      if (!previous || previous.status === "cancelling") return;
      const mayReport = guardReceiptAfterPurge(roomTag);
      recordTransfer({ ...previous, status: "cancelling", error: undefined });
      void handle.cancel().then(
        () => {
          if (!mayReport()) return;
          if (liveHandles.current.has(transferId)) {
            cancelledTransfersRef.current.add(transferId);
          } else {
            const latest = recentTransfers.current.find(
              (row) => row.transferId === transferId,
            );
            if (latest?.status === "failed") {
              const row = {
                ...latest,
                status: "cancelled" as const,
                error: undefined,
              };
              saveDelivery(roomTag, row);
              recordTransfer(row);
            }
          }
        },
        (error: unknown) => {
          if (!mayReport()) return;
          const latest = recentTransfers.current.find(
            (row) => row.transferId === transferId,
          );
          if (latest)
            recordTransfer({
              ...latest,
              status:
                latest.status === "cancelling" ? "preparing" : latest.status,
              error: errorText(error),
            });
        },
      );
    },
    [recordTransfer, roomTag],
  );

  // Delivery state now rides on the bubble, so it has to be findable from a
  // message. transferId is sender-only and is exactly the right key: a received
  // message has no delivery state of ours to report.
  const transfersByMessage = useMemo(() => {
    const byTransfer = new Map<string, TrackedTransfer>();
    for (const transfer of transfers)
      byTransfer.set(transfer.transferId, transfer);
    return byTransfer;
  }, [transfers]);

  // Recent captions stay with their message; the durable pending panel keeps
  // unresolved sends visible and actionable even after a caption ages out.

  // useEffect(() => {
  //   if (textareaRef.current) {
  //     textareaRef.current.style.height = "auto";
  //     textareaRef.current.style.height = `${textareaRef.current.scrollHeight}px`;
  //   }
  // }, [newMessage]);

  return (
    <div
      onDragEnter={handleDragEnter}
      onDragLeave={handleDragLeave}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      className='relative flex min-h-0 flex-1 flex-col overflow-hidden lg:my-2'
    >
      {isDragging && (
        <div className='pointer-events-none absolute inset-0 z-[60] flex items-center justify-center bg-white/85 dark:bg-black/85'>
          <div className='border-2 border-dashed border-orange-500 px-8 py-6 text-center'>
            <p className='font-mono text-sm font-bold tracking-[0.15em] text-orange-700 uppercase dark:text-orange-400'>
              Drop to send
            </p>
            <p className='mt-1 text-xs text-zinc-600 dark:text-zinc-400'>
              Files go straight to your peers — never to a server.
            </p>
          </div>
        </div>
      )}

      <div className='relative z-10 flex min-h-0 flex-1 flex-col'>
        {roomUrl && (
          <RoomStatusBar
            status={status}
            onLeave={leaveRoom}
            connection={
              <RoomConnectionChoice
                privateGroup={Boolean(
                  roomId &&
                  sharedRoomName(roomUrl) &&
                  signalingServerConnectionState.isConnected &&
                  signalingServerConnectionState.isVerified,
                )}
                reconnect={
                  !relayStatus &&
                  roomId &&
                  signalingServerConnectionState.isConnected
                    ? async () => {
                        await disconnectFromRoom(roomId, false);
                        await connectRoom(roomUrl);
                      }
                    : undefined
                }
              />
            }
          >
            <RoomName key={roomUrl} roomUrl={roomUrl} />
          </RoomStatusBar>
        )}
        {/* Status, errors and queued transfers share one height budget, so
            several simultaneous problems cannot crowd history offscreen. */}

        <div
          role='region'
          aria-label='Room status'
          className='max-h-[25%] shrink-0 overflow-y-auto overscroll-contain empty:hidden'
        >
          <HandshakeStatusBanner />

          {sendError && (
            <div
              role='alert'
              className='shadow-brutal-sm relative z-50 mx-3 mb-2 max-w-sm shrink-0 self-end border-2 border-red-700 bg-red-50 px-3 py-2 text-sm text-red-800 lg:mx-5 dark:bg-red-950 dark:text-red-200'
            >
              {sendError}
            </div>
          )}

          <PendingTransfers
            embedded
            roomTag={roomTag}
            onRetried={(results) => {
              for (const result of results) {
                const previous =
                  recentTransfers.current.find(
                    (row) => row.transferId === result.transferId,
                  ) ?? readUnconfirmedDelivery(roomTag, result.transferId);
                const retry = settledTransfer(
                  result.transferId,
                  "",
                  result,
                  undefined,
                  false,
                );
                const row = previous ? applyRetry(previous, retry) : retry;
                saveDelivery(roomTag, row);
                recordTransfer(row);
              }
            }}
            onCancelled={(id) => {
              const previous =
                recentTransfers.current.find((row) => row.transferId === id) ??
                readUnconfirmedDelivery(roomTag, id);
              const row = {
                transferId: id,
                label: "",
                ...previous,
                status: "cancelled" as const,
                error: undefined,
              };
              saveDelivery(roomTag, row);
              recordTransfer(row);
            }}
            key={roomId}
            roomId={roomId}
            channelLabel={selectedChannel}
            liveTransferIds={transfers
              .filter(
                (transfer) =>
                  transfer.status === "preparing" ||
                  transfer.status === "cancelling",
              )
              .map((transfer) => transfer.transferId)}
          />
        </div>

        {notJoined && <NotJoined onJoin={join} />}

        {/* Outside the status area above, whose height is capped: the notice
            and its buttons must show whole on a phone. */}
        {recovery.view.visible && (
          <div className='min-h-0 shrink-0 overflow-y-auto overscroll-contain'>
            <ServerUnreachable
              host={serverHost(signalingServerUrl)}
              secondsToNextAttempt={recovery.view.secondsToNextAttempt}
              onTryNow={recovery.tryNow}
            />
          </div>
        )}

        {inviteUrl.length > 0 && (
          <div className='max-h-[75%] min-h-0 overflow-y-auto overscroll-contain'>
            {roomUrl && sharedRoomName(roomUrl) ? (
              <NamedRoomInvitation key={roomUrl} room={roomUrl} />
            ) : (
              <InvitePanel
                inviteUrl={inviteUrl}
                pinRequired={roomPolicy.authMode === "pin"}
                canShare={typeof navigator.share === "function"}
              />
            )}
          </div>
        )}

        {/* One scroll owner followed by one measured composer row. Keeping the
            empty list mounted preserves the same geometry before the first
            message instead of switching layout modes. */}
        <div
          className='room-transcript'
          data-empty={selectedMessages.length === 0}
        >
          <img
            className='room-watermark'
            src={LOGO_TIGHT}
            alt=''
            aria-hidden='true'
            draggable={false}
          />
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
            aria-label={`Messages in ${selectedChannel}`}
            aria-live='polite'
            aria-relevant='additions text'
            tabIndex={0}
            className='relative h-full overflow-x-hidden overflow-y-auto overscroll-contain'
          >
            <div ref={messageContentRef} className='flow-root'>
              {selectedMessages.map((message) => (
                <MessageItem
                  key={`${message.sha512Hex}-${message.timestamp}`}
                  message={message}
                  roomTag={roomTag || undefined}
                  roomId={roomId}
                  transfer={
                    message.transferId === undefined
                      ? undefined
                      : transfersByMessage.get(message.transferId)
                  }
                  onCancelTransfer={cancelTransfer}
                />
              ))}
            </div>
          </div>
        </div>

        <MessageInput
          handleFiles={handleFiles}
          onSend={(message, channel) => sendFromComposer([message], channel)}
          relayNext={relayNext}
          onRelayChange={(selected) => {
            setRelayNext(selected);
            setRelayReceipt("");
          }}
          relayStatus={relayStatus}
          relayReceipt={relayReceipt}
        />
      </div>
    </div>
  );
};

export default function RoomChat() {
  const invite = useRoomInvite();
  return (
    <ChatPage key={invite.kind === "valid" ? invite.roomUrl : invite.kind} />
  );
}
