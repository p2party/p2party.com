"use client";

import { ConnectionReport } from "../components/VolunteerControls";
import {
  namedRelayProblems,
  subscribeTimeline,
} from "../lib/connectionTimeline";

import { NamedRoomInvitation } from "../components/room/NamedRoomInvitation";
import { sharedRoomName } from "../protocol/roomUiKeys";

import {
  useState,
  useRef,
  useCallback,
  useMemo,
  useSyncExternalStore,
} from "react";

import { useRoomInvite } from "../hooks/useRoomInvite";
import { useRoom } from "../hooks/useRoom";
import HandshakeStatusBanner from "../components/custom/HandshakeStatusBanner";
import PendingTransfers from "../components/custom/PendingTransfers";
import { guardReceiptAfterPurge } from "../protocol/roomUiStorage";
import {
  unresolvedHandshakeFailures,
  worstHandshakeFailure,
} from "../protocol/handshakeFailures";
import type { SendMessageResult, MessageTransferHandle } from "../protocol/v4";
import {
  applyRetry,
  settledTransfer,
  saveDelivery,
  readUnconfirmedDelivery,
  updateTransferHistory,
  type TrackedTransfer,
} from "../protocol/delivery";

import {
  roomDisplayName,
  saveRoomName,
  tryRoomUiTag,
} from "../protocol/roomUiKeys";
import { absoluteRoomInviteUrl } from "../protocol/roomAccess";
import { useJoinRoom } from "../hooks/useJoinRoom";
import { useSignalingRecovery } from "../hooks/useSignalingRecovery";
import { serverHost } from "../lib/roomConnection";
import { roomStatus } from "../lib/roomStatus";
import { roomTitle } from "../lib/roomPeople";
import RoomPage, { RoomPanelArea } from "../components/room/RoomPage";
import { RoomNotice } from "../components/room/RoomNotice";
// Not lazy: it must appear the moment the room decides to show it, and a chunk
// still loading then would leave the status area blank.
import ServerUnreachable from "../components/room/ServerUnreachable";

// Not lazy either: each is small, and as separate chunks they arrived in two
// more round trips after the room had hydrated.
import MessageItem from "../components/MessageItem";
import InvitePanel from "../components/room/InvitePanel";
import NotJoined from "../components/room/NotJoined";

import { useRoomLayout } from "../components/custom/ChatLayout";
import { usePeerRoomShown, type PeerRoomRequest } from "../lib/peerRoom";

import type { RoomView } from "../lib/roomView";

const deliveryResultFrom = (error: unknown): SendMessageResult | undefined => {
  if (!error || typeof error !== "object" || !("result" in error))
    return undefined;
  return (error as { result?: SendMessageResult }).result;
};

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : "Message transfer failed";

/**
 * A words-and-PIN room as the room page shows it: the SDK's store, the join
 * dialog's answers and this tab's record of what it sent, as one RoomView.
 */
const useNamedRoomView = (): RoomView => {
  const {
    messages,
    peers,
    channels,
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
    connectingPeers,
    // purgeRoom,
  } = useRoom();

  const failure = useMemo(
    () =>
      worstHandshakeFailure(
        unresolvedHandshakeFailures(handshakeStatusByPeer, peers),
      ),
    [handshakeStatusByPeer, peers],
  );
  const relayProblems = useSyncExternalStore(
    subscribeTimeline,
    namedRelayProblems,
    namedRelayProblems,
  );
  const relayFailure = Array.from(relayProblems).find(
    ([id]) =>
      !reachablePeers.some(
        (peer) =>
          peer.peerId === id ||
          peer.peerPublicKey === handshakeStatusByPeer[id]?.peerPublicKey,
      ),
  );
  const showRelayFailure =
    relayFailure &&
    (!failure ||
      failure.status.reason === "transport" ||
      failure.status.reason === "transport-exhausted");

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
  const status = roomStatus({
    joined,
    connected: signalingServerConnectionState.isConnected,
    verified: signalingServerConnectionState.isVerified,
    unreachable: recovery.view.visible,
    reachable: reachablePeers.length,
    connecting: connectingPeers,
    failed: Boolean(failure || showRelayFailure),
  });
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

  const leaveRoom = useCallback(() => {
    void leave().catch((error: unknown) => {
      console.error("Could not leave the room cleanly", error);
    });
  }, [leave]);
  // The banners' Reconnect: drop this room's connection and open it again.
  const restartRoom = async () => {
    if (!roomUrl) return;
    if (roomId && signalingServerConnectionState.isConnected)
      await disconnectFromRoom(roomId, false);
    await connectRoom(roomUrl);
  };

  const liveHandles = useRef(new Map<string, MessageTransferHandle>());
  const cancelledTransfersRef = useRef(new Set<string>());

  const selectedMessages = useMemo(
    () =>
      messages.filter((message) => message.channelLabel === selectedChannel),
    [messages, selectedChannel],
  );

  // Alone in a room with nothing in it yet: the room's first job is to be
  // shared, so the link is the page rather than a menu item.
  const isAloneInEmptyRoom =
    status?.tone === "waiting" && selectedMessages.length === 0;
  const inviteUrl = useMemo(
    () =>
      isAloneInEmptyRoom && roomUrl
        ? absoluteRoomInviteUrl(roomUrl, roomPolicy)
        : "",
    [isAloneInEmptyRoom, roomUrl, roomPolicy],
  );

  const startTransfer = useCallback(
    (
      payload: string | File,
      channel: string,
    ): MessageTransferHandle | undefined => {
      setSendError("");
      let handle: MessageTransferHandle;
      try {
        handle = sendMessage(payload, channel);
      } catch (error) {
        setSendError(errorText(error));
        return undefined;
      }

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
    [sendMessage, roomTag, recordTransfer],
  );

  const sendFromComposer = useCallback(
    async (payloads: (string | File)[], channel: string): Promise<boolean> => {
      return (
        payloads.length > 0 &&
        payloads.map((data) => startTransfer(data, channel)).every(Boolean)
      );
    },
    [startTransfer],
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
  const notices = (
    <>
      {showRelayFailure && roomUrl ? (
        <HandshakeStatusBanner
          key={relayFailure[0] + relayFailure[1]}
          relayProblem={relayFailure[1]}
          room={roomUrl}
          reconnect={() => connectRoom(roomUrl)}
          restart={restartRoom}
        />
      ) : (
        failure &&
        roomUrl && (
          <HandshakeStatusBanner
            key={failure.peerId + "-" + (failure.status.reason ?? "transport")}
            failure={failure.status}
            room={roomUrl}
            reconnect={() => connectRoom(roomUrl)}
            restart={restartRoom}
          />
        )
      )}

      {(failure || showRelayFailure) && <ConnectionReport />}
      {sendError && <RoomNotice tone='bad'>{sendError}</RoomNotice>}

      <PendingTransfers
        embedded
        roomTag={roomTag}
        onRetried={(results) => {
          for (const result of results) {
            // A deleted pending row is never evidence of delivery. Update only a
            // transfer this room still owns, using the SDK's recipient receipts.
            const saved = readUnconfirmedDelivery(roomTag, result.transferId);
            if (!saved) continue;
            const previous =
              recentTransfers.current.find(
                (row) => row.transferId === result.transferId,
              ) ?? saved;
            const retry = settledTransfer(
              result.transferId,
              "",
              result,
              undefined,
              false,
            );
            const row = applyRetry(previous, retry);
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
    </>
  );

  const panels = (
    <>
      {notJoined && <NotJoined onJoin={join} />}

      {/* Outside the status area, whose height is capped: the notice and its
          buttons must show whole on a phone. */}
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
        <RoomPanelArea>
          {roomUrl && sharedRoomName(roomUrl) ? (
            <NamedRoomInvitation key={roomUrl} room={roomUrl} />
          ) : (
            <InvitePanel
              inviteUrl={inviteUrl}
              pinRequired={roomPolicy.authMode === "pin"}
              canShare={typeof navigator.share === "function"}
            />
          )}
        </RoomPanelArea>
      )}
    </>
  );

  return {
    key: roomId + "/" + selectedChannel,
    name: roomUrl ? roomDisplayName(roomUrl) : undefined,
    rename: roomUrl
      ? (name) => {
          saveRoomName(roomUrl, name);
          return roomDisplayName(roomUrl);
        }
      : undefined,
    // Counted as the room's menus count people: someone alone is "Only you".
    tabTitle: roomTitle(reachablePeers.length, connectingPeers),
    status,
    leave: leaveRoom,
    notices,
    panels,
    messages: selectedMessages.map((message) => (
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
    )),
    messageCount: selectedMessages.length,
    messagesLabel: `Messages in ${selectedChannel}`,
    composer: {
      canSend: channels.length > 0,
      sendText: (text) => sendFromComposer([text], selectedChannel),
      sendFiles: handleFiles,
    },
  };
};

const ChatPage = () => <RoomPage view={useNamedRoomView()} />;

/**
 * The room page before its room has anything to show: the frame, a name and
 * one line saying what is happening, at once, while the room's code arrives
 * or its address is read.
 */
const openingView = (kind?: PeerRoomRequest["kind"]): RoomView => ({
  key: "opening",
  name: "Room",
  tabTitle: "Room · p2party",
  status: {
    text:
      kind === "join"
        ? "Opening the invitation…"
        : kind === "restore"
          ? "Reconnecting…"
          : kind
            ? "Opening your room…"
            : "Opening…",
    tone: "pending",
  },
  messages: null,
  messageCount: 0,
  messagesLabel: "Messages in this room",
  composer: null,
});

/**
 * The room page, for whichever room is open: one its members keep, shown as
 * its session describes it, or the words-and-PIN room the address names.
 */
export default function RoomChat() {
  const invite = useRoomInvite();
  const { membersRoom } = useRoomLayout();
  const shown = usePeerRoomShown();
  if (membersRoom)
    return (
      <RoomPage
        key={membersRoom.id}
        view={shown?.view ?? openingView(membersRoom.kind)}
      />
    );
  if (invite.kind === "pending") return <RoomPage view={openingView()} />;
  return (
    <ChatPage key={invite.kind === "valid" ? invite.roomUrl : invite.kind} />
  );
}
