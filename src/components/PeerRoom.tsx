import { useEffect, useMemo, useState } from "react";
import { ArrowPathIcon } from "@heroicons/react/20/solid";

import { Button } from "./button";
import { CopyPrivateCode, PastePrivateCode } from "./VolunteerControls";
import { RoomNotice } from "./room/RoomNotice";
import { RoomPanelArea } from "./room/RoomPage";
import { RoomPanel, RoomPanelText } from "./room/RoomPanel";
import { PeerEntry } from "./room/PeerEntry";
import { PeerInvitation } from "./room/PeerInvitation";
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
} from "../lib/rollingGroupInvite";
import { ROLLING_TEXT_BYTES } from "../lib/rollingGroupRecords";

import type { ReactNode } from "react";
import type { RoomView } from "../lib/roomView";

/**
 * A room kept by its members, as the room page shows it. The session
 * (usePeerRoomSession) holds the room; this turns its state into the page's
 * view and hands it to the page through lib/peerRoom, so the room stays open
 * while the visitor looks at another page of the site.
 */

const IDLE_TITLE = "Room · p2party";

/** The header's line: how the room is doing, in the named room's words. */
function statusOf(room: PeerRoomSession): RoomStatus | null {
  switch (room.phase) {
    case "checking":
      return { text: "Checking this invitation…", tone: "pending" };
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
      // A room with members and no live link is not ready, whatever it holds.
      return room.members.length > 1 && room.reachable === 0
        ? { text: "Reconnecting…", tone: "pending" }
        : roomStatus({
            joined: true,
            connected: true,
            verified: true,
            unreachable: false,
            reachable: room.reachable,
            connecting: 0,
            failed: false,
          });
    default:
      return null;
  }
}

/** What the room has to say under its header while the visitor is in it. */
function Notices({
  room,
  inviting,
  onNamedRoom,
}: {
  room: PeerRoomSession;
  /** The invitation panel is up: it says what a guest's arrival is doing. */
  inviting: boolean;
  onNamedRoom?: () => void;
}) {
  if (room.phase !== "live") return null;
  return (
    <>
      {room.leaving && (
        <RoomNotice>Letting the room know you’re leaving…</RoomNotice>
      )}
      {room.unconfirmed && (
        <RoomNotice>
          The room hasn’t confirmed that you left. Keeping this tab open gives
          the others time to reconnect. Leave room again to leave now.
        </RoomNotice>
      )}
      {(room.electing || room.newHost) && (
        <RoomNotice label='Room host'>
          {room.electing ? (
            "Choosing the next host automatically…"
          ) : (
            <>
              Hosting transferred automatically to{" "}
              <strong>{room.newHost}</strong>
            </>
          )}
        </RoomNotice>
      )}
      {room.resumedBytes !== null && (
        <RoomNotice>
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
      )}
      {room.everyoneGone && (
        <RoomNotice>
          {room.handoffReady
            ? "Waiting to reconnect with the room. Your browser will try again automatically."
            : room.reusableRoom
              ? "You’ve lost your connection to the room. Keep this tab open to reconnect, or open the same link when a member is online."
              : "You’ve lost your only connection to the room. If no one reconnects, ask another member for a new invitation."}{" "}
          <button
            type='button'
            className='cursor-pointer underline'
            onClick={room.retryLinks}
          >
            Retry connections
          </button>
        </RoomNotice>
      )}
      {room.invitation && room.step && !inviting && (
        <RoomNotice>{room.step}</RoomNotice>
      )}
      {room.notice && <RoomNotice>{room.notice}</RoomNotice>}
      {room.sendError && <RoomNotice tone='bad'>{room.sendError}</RoomNotice>}
      {room.offersNamedRoom && onNamedRoom && (
        <RoomNotice>
          <button
            type='button'
            className='cursor-pointer underline'
            onClick={onNamedRoom}
          >
            Use words and a PIN instead (opens a separate room; our server will
            see who joins)
          </button>
        </RoomNotice>
      )}
    </>
  );
}

function useShown(id: number, room: PeerRoomSession, onNamedRoom?: () => void) {
  const [qrOpen, setQrOpen] = useState(false);
  const live = room.phase === "live";
  const alone = room.members.length <= 1;
  const paged = !!room.history?.latest;
  // The invitation is the page while its maker is alone in an empty room, as
  // in a words-and-PIN room; it also stays while its QR code is being shown
  // or an invitation carried by hand is waiting for its reply.
  const inviting =
    live &&
    room.isHost &&
    (!!room.pending ||
      (alone && room.messageTotal === 0) ||
      (qrOpen && !!room.invitation));
  const view: RoomView = {
    key: id + "/" + (room.history?.start ?? ""),
    name: room.isGuest && !room.active ? "Room invitation" : "Your room",
    tabTitle: room.active ? roomTitle(room.reachable, 0) : IDLE_TITLE,
    status: statusOf(room),
    leave: room.leave,
    leaving: room.leaving,
    notices: (
      <Notices room={room} inviting={inviting} onNamedRoom={onNamedRoom} />
    ),
    panels:
      !live || inviting ? (
        <RoomPanelArea>
          {live ? (
            <PeerInvitation room={room} onQr={setQrOpen} />
          ) : (
            <PeerEntry room={room} onNamedRoom={onNamedRoom} />
          )}
        </RoomPanelArea>
      ) : undefined,
    messages: (
      <>
        {room.history && <TranscriptPager {...room.history} />}
        {room.messages.map((message) => (
          <PeerMessageRow
            key={message.id}
            message={message}
            waiting={
              message.transferId
                ? room.waitingFor.get(message.transferId)
                : undefined
            }
            wire={
              message.wire ??
              (message.transferId
                ? room.sentWire.get(message.transferId)
                : undefined)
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
          // Someone alone waits for a guest; a member whose links dropped can
          // keep writing while they return.
          allowDraft: !alone,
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
          summary: peopleHere(room.reachable, 0),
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
  onNamedRoom,
}: {
  id: number;
  options: PeerRoomSessionOptions;
  onNamedRoom?: () => void;
}) {
  const room = usePeerRoomSession(options);
  useShow(id, useShown(id, room, onNamedRoom));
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
      name: "Room invitation",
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
  onNamedRoom,
}: {
  request: PeerRoomRequest & { id: number };
  /** The saved client: invitations travel by hand. */
  offline?: boolean;
  onClose: () => void;
  /** Open a words-and-PIN room instead, where the site can. */
  onNamedRoom?: () => void;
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

  if (request.kind !== "join")
    return (
      <Session
        id={id}
        onNamedRoom={onNamedRoom}
        options={{
          offline,
          onClose,
          startOnOpen:
            request.kind !== "create" || !(request.configure ?? offline),
          ...(request.kind === "create"
            ? { initialLookup: request.initialLookup }
            : request.kind === "restore"
              ? { handoff: request.handoff }
              : {
                  volunteer: request.volunteer,
                  offer: request.volunteer.offer,
                }),
        }}
      />
    );
  if (!invitation)
    return (
      <Notice id={id} title='Open an invitation'>
        <RoomPanelText>
          Paste the invitation you were sent. It is read on this device.
        </RoomPanelText>
        {opened && !pasted && (
          <p className='vol-error' role='alert'>
            This invitation could not be read. Ask for the complete link.
          </p>
        )}
        <PastePrivateCode
          label='Invitation'
          action='Read invitation'
          problem='Paste the complete invitation you were sent.'
          accept={(value) => {
            readRoomInvitation(value, offline);
            setPasted(value);
          }}
        />
      </Notice>
    );
  if (invitation.kind === "retired")
    return (
      <Notice id={id} title='This invitation uses an older room format'>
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
        onNamedRoom={onNamedRoom}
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
    <Notice id={id} title='This invitation has expired'>
      <RoomPanelText>
        Ask the person who sent it for a new room link.
      </RoomPanelText>
    </Notice>
  ) : (
    <Notice id={id} title='This invitation opens in the offline app'>
      <RoomPanelText>
        Ask for a room link instead, or open it in the offline app.
      </RoomPanelText>
      <div className='mt-4 flex flex-wrap items-center gap-3'>
        <CopyPrivateCode
          value={rollingInviteLink(invitation.offer)}
          label='Copy invitation'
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
