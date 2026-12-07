import { useState } from "react";

import { Button } from "../button";
import { PastePrivateCode, SelectToCopy } from "../VolunteerControls";
import { RoomFactsLine } from "../PrivateGroupSharing";
import { InviteQr } from "./InviteQr";
import { RoomInvitation } from "./RoomInvitation";
import { RoomWords } from "./RoomWords";
import { groupEntryLink, rollingInviteLink } from "@p2party/rooms";
import { roomLink } from "../../lib/roomRoutes";

import { useCopy } from "../../hooks/useCopy";

import type { PeerRoomSession } from "../../hooks/usePeerRoomSession";

const clockTime = (time: number) => new Date(time).toLocaleTimeString();

/**
 * The invitation of a room kept by its members, in the room page's own
 * invitation panel. The host of a room on p2party.com shares a link; in the
 * saved client an invitation goes to one guest by hand and their reply comes
 * back the same way.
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
  const [qrOpen, setQr] = useState(false);
  const setQrOpen = (open: boolean) => {
    setQr(open);
    onQr?.(open);
  };
  const { invitation, pending } = room;
  const { result, copy } = useCopy();
  const manual = result === "manual";
  // What a guest's arrival is doing shows at the foot of the panel, so it
  // never moves the link or the code the host is showing.
  const feedback =
    (invitation && room.step) ||
    (result === "copied"
      ? pending
        ? "Invitation copied."
        : "Link copied."
      : "");
  const shared = invitation
    ? roomLink(groupEntryLink(invitation))
    : pending
      ? rollingInviteLink(pending)
      : "";
  const copyShared = () => void copy(shared);

  if (pending)
    return (
      <RoomInvitation
        inDialog={inDialog}
        feedback={feedback}
        actions={
          room.staleInvite ? (
            room.canReinvite ? (
              <Button color='orange' disabled={room.busy} onClick={room.invite}>
                Create fresh invitation
              </Button>
            ) : (
              <Button
                outline
                disabled={room.busy}
                onClick={room.cancelInvitation}
              >
                {room.expired
                  ? "Dismiss expired invitation"
                  : "Cancel invitation"}
              </Button>
            )
          ) : (
            <>
              <Button color='orange' onClick={copyShared}>
                Copy invitation
              </Button>
              <Button
                outline
                disabled={room.busy}
                onClick={room.cancelInvitation}
              >
                Cancel invitation
              </Button>
            </>
          )
        }
      >
        {room.staleInvite ? (
          <p className='invite-instructions' role='status'>
            {room.expired
              ? "This invitation expired before your guest was admitted."
              : "The room changed or the connection closed before your guest was admitted."}
          </p>
        ) : (
          <>
            <p className='invite-instructions'>
              Send the invitation privately to one guest. When they send back
              their reply, paste it below and choose Admit guest. It expires at{" "}
              {clockTime(pending.expiresAt)}.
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
                  problem='Use the complete reply from the guest you invited. If the room changed or the invitation expired, create a fresh invitation.'
                  accept={room.admit}
                />
              )}
            </div>
          </>
        )}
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
                Cancel invitation
              </Button>
            )
          )
        }
      >
        <p className='invite-instructions' role='status'>
          {room.busy
            ? "Making your link…"
            : room.openTicket
              ? "An invitation is already open. Its guest can join using the link they received."
              : room.canInvite
                ? room.linkInvitations
                  ? "This room has no link now. A new one lets people join."
                  : "Invite one person at a time. Each invitation is answered by hand."
                : "Inviting is paused while the room reconnects."}
        </p>
        {room.canUseWords && <RoomWords room={room} />}
      </RoomInvitation>
    );

  return (
    <RoomInvitation
      inDialog={inDialog}
      feedback={feedback}
      actions={
        <>
          <Button color='orange' onClick={copyShared}>
            Copy link
          </Button>
          <Button
            outline
            aria-expanded={qrOpen}
            onClick={() => setQrOpen(!qrOpen)}
          >
            {qrOpen ? "Hide QR code" : "Show QR code"}
          </Button>
          <Button outline disabled={room.busy} onClick={room.cancelInvitation}>
            {room.reusableLink ? "Revoke link" : "Cancel invitation"}
          </Button>
        </>
      }
    >
      <p className='invite-instructions'>
        {room.reusableLink
          ? "Anyone with this link can join until you revoke it. Keep this tab open so they can."
          : `Share this link privately. The first person to open it can join. It expires at ${clockTime(invitation.expires)}.`}
      </p>
      <RoomFactsLine config={room.config} />
      {room.canUseWords && <RoomWords room={room} />}
      {manual && (
        <div className='site-tokens mt-3'>
          <SelectToCopy value={shared} />
        </div>
      )}
      {qrOpen && (
        <div className='invite-sharing-body'>
          <p>Scan with a phone camera to join.</p>
          <InviteQr url={shared} label='QR code for the room link' />
        </div>
      )}
    </RoomInvitation>
  );
}
