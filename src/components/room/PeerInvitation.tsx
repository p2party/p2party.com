import { useEffect, useState, type ReactNode } from "react";

import { Alert, AlertTitle } from "../alert";
import { Button } from "../button";
import { PastePrivateCode, SelectToCopy } from "../VolunteerControls";
import { RoomFactsLine } from "../PrivateGroupSharing";
import { InviteQr } from "./InviteQr";
import { CodeQr } from "./CodeQr";
import { CodeScanner } from "./CodeScanner";
import { RoomInvitation } from "./RoomInvitation";
import { RoomWords } from "./RoomWords";
import { rollingInviteLink } from "@p2party/rooms";

import { roomLink } from "../../lib/roomRoutes";
import { useCopy } from "../../hooks/useCopy";

import type { PeerRoomSession } from "../../hooks/usePeerRoomSession";

const clockTime = (time: number) => new Date(time).toLocaleTimeString();

/** Give the code the viewport, even when the invitation itself scrolls. */
function ShowQr({
  title,
  onQr,
  children,
}: {
  title: string;
  onQr?: (open: boolean) => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open || !onQr) return;
    onQr(true);
    return () => onQr(false);
  }, [open, onQr]);
  return (
    <>
      <Button outline aria-haspopup='dialog' onClick={() => setOpen(true)}>
        Show QR code
      </Button>
      <Alert className='invite-qr' open={open} onClose={setOpen}>
        <AlertTitle>{title}</AlertTitle>
        {children}
        <Button outline className='min-h-11' onClick={() => setOpen(false)}>
          Hide QR code
        </Button>
      </Alert>
    </>
  );
}

/**
 * The invitation of a room kept by its members, in the room page's own
 * invitation panel. A hosted room can share a link or use the saved
 * client's room-code and reply exchange with an individual guest.
 */
export function PeerInvitation({
  room,
  inDialog = false,
  onQr,
}: {
  room: PeerRoomSession;
  inDialog?: boolean;
  /** Told when the QR code shows or hides: the page keeps the panel up
   * while someone is scanning it. */
  onQr?: (open: boolean) => void;
}) {
  const { invitation, pending } = room;
  const { result, copy } = useCopy();
  const manual = result === "manual";
  // What a guest's arrival is doing shows at the foot of the panel, so it
  // never moves the link or the code the host is showing.
  const feedback =
    (!pending && invitation && room.step) ||
    (result === "copied"
      ? pending
        ? "Room code copied."
        : "Link copied."
      : "");
  const code = pending ? rollingInviteLink(pending) : "";
  const shared = pending
    ? room.offline
      ? code
      : roomLink(code)
    : (room.shareUrl ?? "");
  const codeButton = room.linkInvitations && room.canIssueCode && (
    <Button outline onClick={room.inviteByHand}>
      Create a room code
    </Button>
  );
  const closeControl = (
    <>
      {room.closeInvitations && (
        <div className='mt-3 flex flex-wrap items-center gap-2'>
          <Button
            outline
            className='min-h-11'
            disabled={
              room.busy ||
              room.admitting ||
              room.words.busy ||
              room.words.pending
            }
            onClick={room.closeInvitations}
          >
            Close invitations
          </Button>
          <span className='min-w-36 flex-1 text-sm'>
            {room.offline
              ? "Cancel the room code. Current members stay."
              : "Cancel the link and room code and turn off words and PIN. Current members stay."}
          </span>
        </div>
      )}
      {room.invitationReport && (
        <p className='invite-feedback' role='status'>
          {room.invitationReport}
        </p>
      )}
    </>
  );
  const copyShared = () => void copy(shared);

  if (pending)
    return (
      <RoomInvitation
        inDialog={inDialog}
        feedback={feedback}
        actions={
          room.staleInvite ? (
            room.canReinvite ? (
              <Button
                color='orange'
                disabled={room.busy}
                onClick={room.inviteByHand}
              >
                Create a new room code
              </Button>
            ) : (
              <Button
                outline
                disabled={room.busy}
                onClick={room.cancelInvitation}
              >
                {room.expired
                  ? "Dismiss expired room code"
                  : "Cancel room code"}
              </Button>
            )
          ) : (
            <>
              <Button
                color='orange'
                onClick={copyShared}
                disabled={room.closingInvitations}
              >
                Copy room code
              </Button>
              {room.offline && (
                <ShowQr title='Room code'>
                  <CodeQr text={shared} label='QR code for the room code' />
                </ShowQr>
              )}
              <Button
                outline
                disabled={room.busy}
                onClick={room.cancelInvitation}
              >
                Cancel room code
              </Button>
            </>
          )
        }
      >
        {room.closingInvitations ? (
          <p className='invite-instructions' role='status'>
            Closing invitations…
          </p>
        ) : room.staleInvite ? (
          <p className='invite-instructions' role='status'>
            {room.expired
              ? "This room code expired before your guest was admitted."
              : "The room changed or the connection closed before your guest was admitted."}
          </p>
        ) : (
          <>
            <p className='invite-instructions'>
              Send the room code privately to one guest. When they send back
              their reply, paste it below and choose Admit guest. The code
              expires at {clockTime(pending.expiresAt)}.
            </p>
            <div className='site-tokens mt-3'>
              {manual && <SelectToCopy value={shared} />}
              {room.admitting ? (
                <p className='invite-instructions' role='status'>
                  The room is confirming your guest…
                </p>
              ) : (
                <PastePrivateCode
                  label='Guest reply'
                  action='Admit guest'
                  problem='Use the complete reply from your guest. If the room changed or the code expired, create a new room code.'
                  accept={room.admit}
                  scan={(onCode) => <CodeScanner onCode={onCode} />}
                />
              )}
            </div>
          </>
        )}
        {closeControl}
      </RoomInvitation>
    );

  if (!invitation)
    return (
      <RoomInvitation
        inDialog={inDialog}
        actions={
          room.canInvite ? (
            <Button color='orange' onClick={room.invite}>
              {room.linkInvitations ? "Create a new link" : "Invite someone"}
            </Button>
          ) : (
            room.openTicket && (
              <Button outline onClick={room.cancelInvitation}>
                {room.linkInvitations ? "Cancel link" : "Cancel room code"}
              </Button>
            )
          )
        }
      >
        <p className='invite-instructions' role='status'>
          {room.closingInvitations
            ? "Closing invitations…"
            : room.busy
              ? room.linkInvitations
                ? "Making your link…"
                : "Making your room code…"
              : room.openTicket
                ? room.linkInvitations
                  ? "Your guest can join using the link they received."
                  : "Waiting for your guest to return their reply."
                : room.canInvite
                  ? room.linkInvitations
                    ? "This room has no link now. A new one lets people join."
                    : "Send a room code to one guest at a time, then enter their reply here."
                  : "Inviting is paused while the room reconnects."}
        </p>
        {codeButton}
        {room.canUseWords && <RoomWords room={room} />}
        {closeControl}
      </RoomInvitation>
    );

  return (
    <RoomInvitation
      inDialog={inDialog}
      feedback={feedback}
      actions={
        <>
          <Button
            color='orange'
            onClick={copyShared}
            disabled={room.closingInvitations}
          >
            Copy link
          </Button>
          <ShowQr title='Scan to join' onQr={onQr}>
            <InviteQr url={shared} label='QR code for the room link' />
          </ShowQr>
          <Button outline disabled={room.busy} onClick={room.cancelInvitation}>
            {room.reusableLink ? "Revoke link" : "Cancel link"}
          </Button>
        </>
      }
    >
      <p className='invite-instructions'>
        {room.closingInvitations
          ? "Closing invitations…"
          : room.reusableLink
            ? "Copying the address bar shares this invitation. Anyone with the link can join until you revoke it. Keep this tab open for guests."
            : `Share this link privately. The first person to open it can join. It expires at ${clockTime(invitation.expires)}.`}
      </p>
      {room.canUseWords && <RoomWords room={room} />}
      {codeButton}
      {closeControl}
      <details className='room-start-privacy'>
        <summary>Connection privacy</summary>
        <RoomFactsLine config={room.config} />
      </details>
      {manual && (
        <div className='site-tokens mt-3'>
          <SelectToCopy value={shared} />
        </div>
      )}
    </RoomInvitation>
  );
}
