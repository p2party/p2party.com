import { useEffect, useMemo, useState } from "react";
import { ArrowPathIcon } from "@heroicons/react/20/solid";

import { Button } from "./button";
import { CopyPrivateCode, PastePrivateCode } from "./VolunteerControls";
import { RoomNotice } from "./room/RoomNotice";
import { RoomPanelArea } from "./room/RoomPage";
import { RoomPanel, RoomPanelText } from "./room/RoomPanel";
import { PeerEntry } from "./room/PeerEntry";
import { CallPlaybackSettings } from "./room/RoomCall";
import { PeerInvitation } from "./room/PeerInvitation";
import { CodeScanner } from "./room/CodeScanner";
import { RoomWords } from "./room/RoomWords";
import { AlertTitle } from "./alert";
import {
  FileProgressRow,
  PeerMessageRow,
  TranscriptPager,
} from "./room/PeerMessages";
import {
  usePeerRoomSession,
  type PeerRoomSession,
  type PeerRoomSessionOptions,
} from "../hooks/usePeerRoomSession";
import { showPeerRoom, type PeerRoomRequest } from "../lib/peerRoom";
import { receipt } from "../lib/receipt";
import { sayTheWords } from "../lib/sayTheWords";
import {
  configuredServerDirectory,
  signalingHosts,
} from "../lib/serverDirectory";
import {
  readRoomInvitation,
  supportsRoomEncoding,
} from "../lib/roomInvitation";
import { roomInviteFragment } from "../lib/roomRoutes";
import { ROOM_PATH } from "../pages/routeTable";
import { INVITE_ORIGIN } from "../lib/siteServers";
import { peopleHere, roomTitle } from "../lib/roomPeople";
import { useRoomUnread } from "../lib/roomUnread";
import { liveRoomStatus, type RoomStatus } from "../lib/roomStatus";
import {
  BLIND_GROUP_INVITE_PREFIX,
  rollingInviteExpired,
  rollingInviteLink,
  ROLLING_TEXT_BYTES,
} from "@p2party/rooms";

import type { ReactNode } from "react";
import type { RoomView } from "../lib/roomView";

/**
 * A room kept by its members, as the room page shows it. The session
 * (usePeerRoomSession) holds the room; this turns its state into the page's
 * view and hands it to the page through lib/peerRoom, so the room stays open
 * while the visitor looks at another page of the site.
 */

const IDLE_TITLE = "Room · p2party";

const wordsHosts = signalingHosts(configuredServerDirectory());

/** What the servers this room uses can see, as the sidebar lists it. */
const receiptOf = (room: PeerRoomSession) =>
  receipt({
    site: location.host,
    config: room.config,
    offline: room.offline,
    offlineTexts: room.offlineTexts,
    words: room.words.on || room.enteringByWords,
    lookup: room.selectedLookup ?? room.afterIntroduction,
    relay: room.operatorRelay,
    inviterOnly: room.restrictDirect,
    others: room.reachable,
    signaling: wordsHosts,
  });

/** The header's line: how the room is doing. */
function statusOf(room: PeerRoomSession): RoomStatus | null {
  switch (room.phase) {
    case "checking":
      return { text: "Checking room access…", tone: "pending" };
    case "opening":
      return {
        text: room.restoring
          ? "Reconnecting…"
          : room.isGuest
            ? "Joining…"
            : "Opening your room…",
        tone: "pending",
      };
    case "live":
      return liveRoomStatus({
        isHost: room.isHost,
        reachable: room.reachable,
        members: room.members.length,
        reconnecting: room.reconnecting,
        recoveryStage: room.recoveryStage,
        recoveringCount: room.recoveringCount,
        checkingHead: room.checkingHead,
      });
    default:
      return null;
  }
}

/** What the room has to say under its header while the visitor is in it. */
function Notices({
  room,
  inviting,
}: {
  room: PeerRoomSession;
  /** The invitation panel is up: it says what a guest's arrival is doing. */
  inviting: boolean;
}) {
  if (room.phase !== "live") return null;
  if (room.unconfirmed)
    return (
      <RoomNotice key='leave-unconfirmed' persistent>
        The room hasn’t confirmed that you left. Keeping this tab open gives the
        others time to reconnect. Leave room again to leave now.
      </RoomNotice>
    );
  if (room.leaving)
    return (
      <RoomNotice key='leaving'>
        Letting the room know you’re leaving…
      </RoomNotice>
    );
  if (room.sendError)
    return (
      <RoomNotice
        key={"send/" + room.sendError}
        tone='bad'
        onDismiss={room.clearSendError}
      >
        {room.sendError}
      </RoomNotice>
    );
  if (room.resumedBytes !== null)
    return (
      <RoomNotice key='resume' persistent>
        Resuming your attachment · {room.resumedBytes.toLocaleString()} bytes
        confirmed.{" "}
        <button
          type='button'
          className='cursor-pointer underline'
          onClick={room.cancelResume}
        >
          Cancel transfer
        </button>
      </RoomNotice>
    );
  if (room.electing && !room.recoveryStage)
    return (
      <RoomNotice key='election' label='Room host'>
        Choosing the next host automatically…
      </RoomNotice>
    );
  if (room.newHost && !(room.isHost && room.reachable === 0))
    return (
      <RoomNotice
        key={"host/" + room.newHost}
        label='Room host'
        onDismiss={room.clearHostNotice}
      >
        Hosting transferred automatically to{" "}
        <strong>{room.isHost ? "you" : room.newHost}</strong>
      </RoomNotice>
    );
  if (room.everyoneGone && !room.isHost && !room.recoveryStage)
    return (
      <RoomNotice key='reconnect'>
        {room.handoffReady
          ? "Waiting to reconnect with the room. Your browser will try again automatically."
          : room.offlineTexts
            ? "Keep this tab open to reconnect. Joining again as a new member won’t recover missed texts."
            : room.reusableRoom
              ? "You’ve lost your connection to the room. Keep this tab open to reconnect, or open the same link when a member is online."
              : "You’ve lost your connection to the room. If no one reconnects, ask the host to share room access again."}{" "}
        <button
          type='button'
          className='cursor-pointer underline'
          onClick={room.retryLinks}
        >
          Retry connections
        </button>
      </RoomNotice>
    );
  if (room.notice)
    return (
      <RoomNotice key={"notice/" + room.notice} onDismiss={room.clearNotice}>
        {room.notice}
      </RoomNotice>
    );
  if (room.invitation && room.step && !inviting)
    return <RoomNotice key={"invite/" + room.step}>{room.step}</RoomNotice>;
  if (room.operatorRelay)
    return (
      <RoomNotice key={"relay/" + room.operatorRelay}>
        A direct connection wasn’t possible, so your link to the room runs
        through a relay at <bdi>{new URL(room.operatorRelay).host}</bdi>. It
        sees when you send and how much, never what.
      </RoomNotice>
    );
  return null;
}

function SlowLinkHelp({ children }: { children: ReactNode }) {
  const [delayed, setDelayed] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setDelayed(true), 5000);
    return () => clearTimeout(timer);
  }, []);
  return delayed ? (
    <details className='room-start-privacy'>
      <summary>Other ways to join</summary>
      <RoomPanelText>
        Use the host’s words and PIN. If the signaling service is unreachable,
        ask the host for a room code and paste it here.
      </RoomPanelText>
      {children}
    </details>
  ) : null;
}

function useShown(id: number, room: PeerRoomSession, retryEntry?: ReactNode) {
  const unread = useRoomUnread();
  const [qrOpen, setQrOpen] = useState(false);
  const [playbackScope, setPlaybackScope] = useState<string | null>(null);
  const live = room.phase === "live";
  const playbackSettings =
    live && room.calls
      ? (peer?: string) => setPlaybackScope(peer ?? "")
      : undefined;
  const alone = room.members.length <= 1;
  const { own, roomAddress } = room;
  const roomId = roomAddress?.id;
  const localKey = own?.identity;
  // The menu keeps each manual comparison for this session and key pair.
  // Only a new room or local key should restart every member's check.
  const sayWords = useMemo(
    () =>
      roomId && localKey
        ? (member: string) => sayTheWords(roomId, localKey, member)
        : undefined,
    [roomId, localKey],
  );
  const paged = !!room.history?.latest;
  // The invitation is the page while its maker is alone in an empty room; it
  // also stays while its QR code is being shown or an invitation carried by
  // hand is waiting for its reply.
  const inviting =
    live &&
    room.isHost &&
    (!!room.pending ||
      (alone && room.messageTotal === 0) ||
      (qrOpen && !!room.invitation));
  const entryPage = room.isGuest && room.phase === "setup";
  const view: RoomView = {
    key: id + "/" + (room.history?.start ?? ""),
    name:
      room.isGuest && !room.active
        ? room.enteringByWords
          ? "Joining a room"
          : "Room"
        : "Your room",
    tabTitle: room.active ? roomTitle(room.reachable) : IDLE_TITLE,
    status: statusOf(room),
    calls:
      live && room.calls
        ? { ...room.calls, members: room.members, playbackSettings }
        : undefined,
    leave: () => void room.leave(),
    confirmLeave: live && !room.unconfirmed,
    saveAndClose: room.saveAndClose,
    leaving: room.leaving,
    notices: (
      <>
        <Notices room={room} inviting={inviting} />
        {live && room.calls && playbackScope !== null && (
          <CallPlaybackSettings
            session={room.calls.session}
            members={room.members}
            scope={playbackScope}
            choose={setPlaybackScope}
            close={() => setPlaybackScope(null)}
          />
        )}
      </>
    ),
    entryPage: entryPage ? <PeerEntry room={room} /> : undefined,
    panels:
      !entryPage && (!live || inviting) ? (
        <RoomPanelArea>
          {live ? (
            <PeerInvitation room={room} onQr={setQrOpen} />
          ) : (
            <>
              <PeerEntry room={room} />
              {retryEntry && room.entryReusable && room.phase === "opening" && (
                <SlowLinkHelp>{retryEntry}</SlowLinkHelp>
              )}
              {retryEntry &&
                ["failed", "interrupted", "lookup-failed"].includes(
                  room.phase,
                ) && (
                  <RoomPanel title='Use another invitation'>
                    <RoomPanelText>
                      Enter the host’s two room words and four-word PIN, or
                      paste a new invitation.
                    </RoomPanelText>
                    {retryEntry}
                  </RoomPanel>
                )}
            </>
          )}
        </RoomPanelArea>
      ) : undefined,
    unread:
      live && unread
        ? {
            count: unread.count,
            showFirst: () => room.showMessage(unread.first),
          }
        : undefined,
    messages: (
      <>
        {room.history && <TranscriptPager {...room.history} />}
        {room.messages.map((message) => (
          <PeerMessageRow
            key={message.id}
            message={message}
            firstUnread={message.id === unread?.first}
            unread={
              !!unread &&
              message.id >= unread.first &&
              !message.mine &&
              !message.attachment
            }
            queued={room.reconnecting && !room.reachable}
            delivery={
              message.transferId
                ? room.delivery.get(message.transferId)
                : undefined
            }
            unconfirmed={
              !!message.transferId &&
              room.unconfirmedTexts.has(message.transferId)
            }
          />
        ))}
        {!paged &&
          room.receiving.map((file) => (
            <FileProgressRow
              key={file.transferId}
              file={file}
              own={false}
              peerId={file.from ?? ""}
              sender={file.sender}
            />
          ))}
        {!paged &&
          room.failedFiles.map((item) => {
            const changed =
              item.audience && item.audience !== room.fileAudience;
            return (
              <div
                key={item.id}
                className='message-row mb-3 ml-auto w-fit max-w-[85%] border-2 border-red-700 bg-red-50 px-3 py-2 text-sm text-red-900 dark:bg-red-950 dark:text-red-100'
              >
                <p role='status' className='max-w-sm wrap-anywhere'>
                  <bdi className='font-semibold'>{item.name}</bdi>
                  {" · "}
                  {changed
                    ? "Room members changed. Review who’s here and select this file again."
                    : item.reason}
                </p>
                <div className='flex justify-end gap-4'>
                  {item.audience && !changed && (
                    <button
                      type='button'
                      className='min-h-10 cursor-pointer underline disabled:cursor-default disabled:no-underline disabled:opacity-60'
                      aria-label={"Retry sending " + item.name}
                      disabled={
                        !room.canSend ||
                        !!room.sending ||
                        room.resumedBytes !== null
                      }
                      onClick={() => room.retryFile(item)}
                    >
                      Retry
                    </button>
                  )}
                  <button
                    type='button'
                    className='min-h-10 cursor-pointer underline'
                    aria-label={"Dismiss " + item.name}
                    onClick={() => room.dismissFile(item.id)}
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            );
          })}
        {!paged && room.sending && room.sending.total > 1 && (
          <div className='flex items-center justify-end gap-3 text-sm'>
            <span role='status'>
              File {room.sending.position} of {room.sending.total}
            </span>
            <button
              type='button'
              className='min-h-10 cursor-pointer underline'
              onClick={room.cancelSending}
            >
              Cancel remaining files
            </button>
          </div>
        )}
        {!paged && room.sending && (
          <FileProgressRow
            file={room.sending}
            own
            peerId={room.own?.identity ?? ""}
            sender={room.ownName}
            waiting={room.fileWaiting}
            onCancel={room.sending.total > 1 ? undefined : room.cancelSending}
          />
        )}
      </>
    ),
    messageCount:
      room.messageTotal +
      room.receiving.length +
      room.failedFiles.length +
      (room.sending ? 1 : 0),
    showLatest: room.history?.latest,
    messagesLabel: "Messages in this room",
    composer: live
      ? {
          draft: room.draft,
          canSend: room.canSend,
          canQueue: room.canQueueText,
          // Keep the draft and its toolbar in place when the last peer leaves
          // a conversation.
          allowDraft: !alone || room.messageTotal > 0,
          maxLength: ROLLING_TEXT_BYTES,
          transferring: !!room.sending || room.resumedBytes !== null,
          sendText: room.sendText,
          sendFiles: room.sendFiles,
          acceptsDrop:
            room.canSend && !room.sending && room.resumedBytes === null,
        }
      : null,
  };
  return {
    view,
    roomAddress: live ? room.roomAddress : undefined,
    people: live
      ? {
          summary: peopleHere(room.reachable),
          count: room.reachable + 1,
          members: room.members,
          sayWords,
          calls: view.calls,
          epoch: room.epoch,
          handoffReady: room.handoffReady,
          successor: room.successor,
          note: room.canRestore
            ? room.offlineTexts
              ? "Reconnect in this tab within 24 hours to pick up texts. Choosing Leave room clears your return key."
              : "Refreshing within 15 minutes keeps this tab’s chat."
            : "Leaving or refreshing clears this tab’s chat.",
          actions: room.everyoneGone
            ? [
                {
                  label: "Retry connections",
                  icon: ArrowPathIcon,
                  run: room.retryLinks,
                },
              ]
            : [],
        }
      : undefined,
    invitation:
      live && room.isHost ? (
        <PeerInvitation room={room} inDialog />
      ) : live && room.canUseWords ? (
        <>
          <AlertTitle>Room invitations</AlertTitle>
          <RoomWords room={room} />
        </>
      ) : undefined,
    invitationLabel: room.isHost ? undefined : "Room invitations",
    receipt: live ? receiptOf(room) : undefined,
    leave: room.active ? room.leave : undefined,
  };
}

/** Publish what the page shows after every render, and nothing once gone. */
function useShow(id: number, shown: Parameters<typeof showPeerRoom>[1]) {
  useEffect(() => {
    showPeerRoom(id, shown);
  });
  useEffect(() => () => showPeerRoom(id, null), [id]);
}

function Session({
  id,
  options,
  retryEntry,
}: {
  id: number;
  options: PeerRoomSessionOptions;
  retryEntry?: ReactNode;
}) {
  const room = usePeerRoomSession(options);
  useShow(id, useShown(id, room, retryEntry));
  return null;
}

/** A page that only has something to say about an invitation. */
function Notice({
  id,
  title,
  children,
}: {
  id: number;
  title: string;
  children: ReactNode;
}) {
  useShow(id, {
    view: {
      key: String(id),
      name: "Room",
      tabTitle: IDLE_TITLE,
      status: null,
      panels: (
        <RoomPanelArea>
          <RoomPanel title={title}>{children}</RoomPanel>
        </RoomPanelArea>
      ),
      messages: null,
      messageCount: 0,
      messagesLabel: "Messages in this room",
      composer: null,
    },
  });
  return null;
}

/**
 * Open the room a request names. A link or a pasted invitation is read on
 * this device first: nothing is contacted until the visitor chooses Join.
 */
export default function PeerRoom({
  request,
  offline = false,
  hostedEntry,
  onClose,
}: {
  request: PeerRoomRequest & { id: number };
  /** The saved client: invitations travel by hand. */
  offline?: boolean;
  hostedEntry?: ReactNode;
  onClose: () => void;
}) {
  const { id } = request;
  const opened = request.kind === "join" ? request.fragment : undefined;
  const [pasted, setPasted] = useState<string>();
  const invitation = useMemo(() => {
    const text = pasted ?? opened;
    if (!text) return;
    try {
      return readRoomInvitation(text, offline);
    } catch {
      return;
    }
  }, [pasted, opened, offline]);

  if (!supportsRoomEncoding())
    return (
      <Notice id={id} title='Update your browser to open this room'>
        <RoomPanelText>
          This browser lacks features required for encrypted rooms. Open the
          invitation in a current version of Firefox, Chrome, Edge or Safari.
          Joining with words and a PIN needs the same features.
        </RoomPanelText>
        {opened &&
          roomInviteFragment(opened)?.startsWith(
            "#" + BLIND_GROUP_INVITE_PREFIX,
          ) &&
          !offline && (
            <CopyPrivateCode
              value={new URL(ROOM_PATH + opened, INVITE_ORIGIN).href}
              label='Copy room link'
            />
          )}
      </Notice>
    );
  if (request.kind === "retired")
    return (
      <Notice
        id={id}
        title='The room this tab had open uses an older room format'
      >
        <RoomPanelText>
          It can no longer be opened. Ask someone in it to start a new room and
          invite you.
        </RoomPanelText>
      </Notice>
    );
  if (request.kind !== "join")
    return (
      <Session
        id={id}
        retryEntry={request.kind === "door" ? hostedEntry : undefined}
        options={{
          offline,
          onClose,
          startOnOpen:
            request.kind !== "create" || !(request.configure ?? offline),
          ...(request.kind === "create"
            ? { initialLookup: request.initialLookup, words: request.words }
            : request.kind === "restore"
              ? { handoff: request.handoff }
              : request.kind === "door"
                ? {
                    door: { name: request.name, pin: request.pin },
                    kept: request.seat,
                  }
                : {
                    volunteer: request.volunteer,
                    offer: request.volunteer.offer,
                  }),
        }}
      />
    );
  if (!invitation)
    return (
      <Notice id={id} title='Join a room'>
        {offline && (
          <RoomPanelText>Paste the room code the host sent you.</RoomPanelText>
        )}
        {opened && !pasted && (
          <p className='vol-error' role='alert'>
            {offline
              ? "This code is incomplete. Ask the host for the full room code."
              : "This invitation could not be read. Paste the full link or enter the host’s room words and PIN."}
          </p>
        )}
        {offline ? (
          <PastePrivateCode
            label='Room code'
            action='Open room code'
            problem='Paste the full room code.'
            accept={(value) => {
              readRoomInvitation(value, offline);
              setPasted(value);
            }}
            scan={(onCode) => <CodeScanner onCode={onCode} />}
          />
        ) : (
          hostedEntry
        )}
      </Notice>
    );
  if (invitation.kind === "retired")
    return (
      <Notice id={id} title='This room uses an older format'>
        <RoomPanelText>
          Ask the person who sent it to start a new room and invite you.
        </RoomPanelText>
      </Notice>
    );
  if (invitation.kind === "link")
    return (
      <Session
        key={pasted}
        id={id}
        retryEntry={hostedEntry}
        options={{
          entry: invitation.entry,
          // The identity goes with the invitation the tab opened, never
          // with another one pasted since.
          kept: pasted ? undefined : request.seat,
          startOnOpen: true,
          onClose,
        }}
      />
    );
  if (offline || request.hostedCode)
    return (
      <Session
        key={pasted}
        id={id}
        options={{ offer: invitation.offer, offline, onClose }}
      />
    );
  // An invitation carried by hand is answered in the saved client.
  return rollingInviteExpired(invitation.offer) ? (
    <Notice id={id} title='This room code has expired'>
      <RoomPanelText>
        Ask the person who sent it for a new room link.
      </RoomPanelText>
    </Notice>
  ) : (
    <Notice id={id} title='This room code opens in the offline app'>
      <RoomPanelText>
        Ask for a room link instead, or open it in the offline app.
      </RoomPanelText>
      <div className='mt-4 flex flex-wrap items-center gap-3'>
        <CopyPrivateCode
          value={rollingInviteLink(invitation.offer)}
          label='Copy room code'
        />
        <Button
          outline
          href='/downloads/private-group.html'
          download='private-group.html'
        >
          Download the offline app
        </Button>
      </div>
    </Notice>
  );
}
