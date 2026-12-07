import { useEffect, useMemo, useState } from "react";
import { ArrowPathIcon } from "@heroicons/react/20/solid";

import { Button } from "./button";
import { CopyPrivateCode, PastePrivateCode } from "./VolunteerControls";
import { RoomNotice } from "./room/RoomNotice";
import { RoomPanelArea } from "./room/RoomPage";
import { RoomPanel, RoomPanelText } from "./room/RoomPanel";
import { PeerEntry } from "./room/PeerEntry";
import { PeerInvitation } from "./room/PeerInvitation";
import { RoomWords } from "./room/RoomWords";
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
import { readRoomInvitation } from "../lib/roomInvitation";
import { peopleHere, roomTitle } from "../lib/roomPeople";
import { roomStatus, type RoomStatus } from "../lib/roomStatus";
import {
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
      // Old seats may stand paused while the one remaining voter hosts.
      if (room.hostingAlone)
        return room.reconnecting
          ? {
              text: "Hosting · waiting for a member to reconnect",
              tone: "pending",
            }
          : roomStatus(0);
      if (room.reachable && room.recoveringCount)
        return {
          text: `${room.reachable} connected · ${room.recoveringCount} reconnecting`,
          tone: "good",
        };
      return room.reconnecting ||
        (room.members.length > 1 && room.reachable === 0)
        ? {
            text: room.recoveryStage
              ? {
                  peers: "Reconnecting through peers…",
                  introduction: "Looking for your peer…",
                  door: "Contacting the room…",
                  "relay-busy": "Relay busy · trying a direct connection…",
                  "relay-signaling": "Restoring a direct connection…",
                  "relay-data": "Connecting through a relay…",
                  waiting: "Reconnecting · will retry automatically",
                }[room.recoveryStage]
              : "Reconnecting…",
            tone: "pending",
          }
        : roomStatus(room.reachable);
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
  if (room.newHost)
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
  if (room.everyoneGone && !room.recoveryStage)
    return (
      <RoomNotice key='reconnect'>
        {room.isHost
          ? "You’re hosting. Waiting for a member to reconnect."
          : room.handoffReady
            ? "Waiting to reconnect with the room. Your browser will try again automatically."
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

function useShown(id: number, room: PeerRoomSession) {
  const [qrOpen, setQrOpen] = useState(false);
  const live = room.phase === "live";
  const alone = room.members.length <= 1;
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
    leave: () => void room.leave(),
    leaving: room.leaving,
    notices: <Notices room={room} inviting={inviting} />,
    panels:
      !live || inviting ? (
        <RoomPanelArea>
          {live ? (
            <PeerInvitation room={room} onQr={setQrOpen} />
          ) : (
            <PeerEntry room={room} />
          )}
        </RoomPanelArea>
      ) : room.canUseWords ? (
        <div className='room-controls max-h-[25%] shrink-0 overflow-y-auto overscroll-contain'>
          <RoomWords room={room} />
        </div>
      ) : undefined,
    messages: (
      <>
        {room.history && <TranscriptPager {...room.history} />}
        {room.messages.map((message) => (
          <PeerMessageRow
            key={message.id}
            message={message}
            queued={room.reconnecting && !room.reachable}
            unconfirmed={
              !!message.transferId &&
              room.unconfirmedTexts.has(message.transferId)
            }
            waiting={
              message.transferId
                ? room.waitingFor.get(message.transferId)
                : undefined
            }
          />
        ))}
        {!paged &&
          room.receiving.map((file) => (
            <FileProgressRow
              key={file.from + "/" + file.name}
              file={file}
              own={false}
              peerId={file.from ?? ""}
              sender={file.sender}
            />
          ))}
        {!paged && room.sending && (
          <FileProgressRow
            file={room.sending}
            own
            peerId={room.own?.identity ?? ""}
            sender={room.ownName}
            waiting={room.fileWaiting}
            onCancel={room.cancelSending}
          />
        )}
      </>
    ),
    messageCount:
      room.messageTotal + room.receiving.length + (room.sending ? 1 : 0),
    messagesLabel: "Messages in this room",
    composer: live
      ? {
          canSend: room.canSend,
          canQueue: room.canQueueText,
          // Keep the draft and its toolbar in place when the last peer leaves
          // a conversation.
          allowDraft: !alone || room.messageTotal > 0,
          maxLength: ROLLING_TEXT_BYTES,
          transferring: !!room.sending,
          sendText: room.sendText,
          sendFiles: room.sendFiles,
          acceptsDrop: room.canSend && !room.sending,
        }
      : null,
  };
  return {
    view,
    people: live
      ? {
          summary: peopleHere(room.reachable),
          count: room.reachable + 1,
          members: room.members,
          epoch: room.epoch,
          handoffReady: room.handoffReady,
          successor: room.successor,
          note: room.canRestore
            ? "Refreshing within 15 minutes keeps this tab’s chat."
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
      live && room.isHost ? <PeerInvitation room={room} inDialog /> : undefined,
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
}: {
  id: number;
  options: PeerRoomSessionOptions;
}) {
  const room = usePeerRoomSession(options);
  useShow(id, useShown(id, room));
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
  onClose,
}: {
  request: PeerRoomRequest & { id: number };
  /** The saved client: invitations travel by hand. */
  offline?: boolean;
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
        <RoomPanelText>
          {offline
            ? "Paste the room code the host sent you."
            : "Open the room link the host sent you, or paste it here."}
        </RoomPanelText>
        {opened && !pasted && (
          <p className='vol-error' role='alert'>
            {offline
              ? "This code is incomplete. Ask the host for the full room code."
              : "This link is incomplete. Ask the host to use Copy link and send you the full URL."}
          </p>
        )}
        <PastePrivateCode
          label={offline ? "Room code" : "Room link"}
          action={offline ? "Open room code" : "Open room link"}
          problem={
            offline ? "Paste the full room code." : "Paste the full room link."
          }
          accept={(value) => {
            readRoomInvitation(value, offline);
            setPasted(value);
          }}
        />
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
  if (offline)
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
