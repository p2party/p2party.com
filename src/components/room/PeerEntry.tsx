import { lazy, Suspense, useId } from "react";

import { Button } from "../button";
import { RoomAgreement } from "../alerts/ServerNotice";
import { PrivateGroupSharing } from "../PrivateGroupSharing";
import { ConnectionChoices, RoomConnectionChoice } from "../RoomFacts";
import { ConnectionReport, CopyPrivateCode } from "../VolunteerControls";
import { RoomPanel, RoomPanelAction, RoomPanelText } from "./RoomPanel";
import { memberLabel } from "../../hooks/usePeerRoomSession";

import type { ReactNode } from "react";
import type { PeerRoomSession } from "../../hooks/usePeerRoomSession";

const IntroductionOptions = lazy(() => import("../BlindIntroductionSetup"));

const clockTime = (time: number) => new Date(time).toLocaleTimeString();

/**
 * What a room kept by its members shows before the conversation: who would
 * see what and the Join button, how the room is opening, or why it did not.
 * Each is a panel of the room page.
 */

/** The offer of a words-and-PIN room when this one cannot be reached. */
function NamedRoomOffer({ open }: { open?: () => void }) {
  if (!open) return null;
  return (
    <Button outline className='mt-4' onClick={open}>
      Use words and a PIN instead (opens a separate room; our server will see
      who joins)
    </Button>
  );
}

/** Who sees what, the agreement and the one button that joins or creates. */
function BeforeTheRoom({
  room,
  children,
}: {
  room: PeerRoomSession;
  children?: ReactNode;
}) {
  const id = useId();
  const inviter = room.offer?.coordinator.name;
  return (
    <RoomPanel
      title={
        !room.isGuest
          ? "Create a room"
          : inviter
            ? `Join ${inviter}’s room`
            : "Join this room"
      }
    >
      <PrivateGroupSharing
        config={room.config}
        selectedLookup={room.selectedLookup}
        afterIntroduction={room.afterIntroduction}
        restrictDirect={room.restrictDirect}
        volunteer={room.viaVolunteer}
        offline={room.offline}
        paid={room.paid}
        id={id}
      />
      {children}
      {room.isGuest && <RoomAgreement action='Join' offline={room.offline} />}
      <RoomPanelAction
        aria-describedby={id + "-data"}
        disabled={!room.canBegin}
        onClick={room.begin}
      >
        {room.isGuest ? "Join" : "Create room"}
      </RoomPanelAction>
    </RoomPanel>
  );
}

/** The room asks for a name and, where they apply, the visitor's choices. */
function Setup({ room }: { room: PeerRoomSession }) {
  const { offer } = room;
  if (offer && room.expired)
    return (
      <RoomPanel title='Invitation expired'>
        <RoomPanelText role='status'>
          This invitation has expired. Ask your inviter for a fresh one.
        </RoomPanelText>
      </RoomPanel>
    );
  return (
    <BeforeTheRoom room={room}>
      {offer && (
        <RoomPanelText>
          <strong>{memberLabel(offer.coordinator)}</strong> invited you.
          {room.viaVolunteer
            ? " The volunteer will forward your reply when you join."
            : ` Join, then send them the reply before ${clockTime(offer.expiresAt)}.`}
        </RoomPanelText>
      )}
      <label className='vol-field mt-4'>
        Your display name (optional)
        <input
          value={room.name}
          onChange={(event) => room.setName(event.target.value)}
          maxLength={64}
          autoComplete='off'
          placeholder='Name shown to the room'
        />
      </label>
      {room.choosesIntroduction && (
        <div className='group-introduction mt-4'>
          {room.reservedIntroduction && (
            <RoomPanelText>
              Your first link uses the introduction you reserved.
            </RoomPanelText>
          )}
          <Suspense fallback={null}>
            <IntroductionOptions
              key={room.reservedIntroduction ? "reserved" : "sponsored"}
              group
              onPrepared={room.chooseService}
              onStatus={room.setNotice}
            />
          </Suspense>
        </div>
      )}
      {room.offline && (
        <div className='mt-4'>
          <ConnectionChoices
            inviterOnly={
              offer
                ? { checked: room.inviterOnly, change: room.setInviterOnly }
                : undefined
            }
            lookup={{
              checked: room.addressLookup,
              change: room.setAddressLookup,
              fixed: room.addressLookupFixed,
            }}
          />
        </div>
      )}
      <RoomConnectionChoice consentOnly />
      {room.notice && (
        <p className='vol-error' role='alert'>
          {room.notice}
        </p>
      )}
    </BeforeTheRoom>
  );
}

/** The room is opening: what it is doing now. */
function Opening({
  room,
  onNamedRoom,
}: {
  room: PeerRoomSession;
  onNamedRoom?: () => void;
}) {
  if (room.guestReply)
    return (
      <RoomPanel title='Send your reply'>
        <RoomPanelText>
          Copy the reply and send it back to{" "}
          <strong>
            {room.offer
              ? memberLabel(room.offer.coordinator)
              : "the person who invited you"}
          </strong>
          . Keep this tab open. The conversation appears when they admit you.
        </RoomPanelText>
        <CopyPrivateCode value={room.guestReply} label='Copy reply' />
      </RoomPanel>
    );
  return (
    <RoomPanel
      title={
        room.restoring
          ? "Reopening your room"
          : room.isGuest
            ? "Joining the room"
            : "Creating your room"
      }
    >
      <RoomPanelText role='status'>
        {room.step ||
          (room.starting
            ? room.isGuest
              ? "Connecting…"
              : "Making your link…"
            : "Waiting for the room to confirm you…")}
      </RoomPanelText>
      {room.notice && (
        <RoomPanelText role='status'>{room.notice}</RoomPanelText>
      )}
      {room.offersNamedRoom && <NamedRoomOffer open={onNamedRoom} />}
    </RoomPanel>
  );
}

/** The room did not open: why, and every way on. */
function Failed({
  room,
  onNamedRoom,
}: {
  room: PeerRoomSession;
  onNamedRoom?: () => void;
}) {
  return (
    <RoomPanel
      title={
        room.expired
          ? "Invitation expired"
          : room.isGuest
            ? "Couldn’t join the room"
            : "Couldn’t open the room"
      }
    >
      <RoomPanelText role='alert'>{room.failure}</RoomPanelText>
      <ConnectionReport />
      {room.viaVolunteer && (
        <RoomPanelText>
          Keep both tabs open. If these networks can’t connect directly, try
          another network and ask the volunteer for a fresh invitation.
        </RoomPanelText>
      )}
      {room.canRetry && (
        <>
          {room.entryReusable && (
            <RoomPanelText>You can use this link again.</RoomPanelText>
          )}
          <RoomPanelAction onClick={room.begin}>Try again</RoomPanelAction>
        </>
      )}
      {room.offersNamedRoom && <NamedRoomOffer open={onNamedRoom} />}
    </RoomPanel>
  );
}

/** The panel for the session's phase, or nothing once the room is live. */
export function PeerEntry({
  room,
  onNamedRoom,
}: {
  room: PeerRoomSession;
  /** Open a words-and-PIN room instead. Absent where there is none to open. */
  onNamedRoom?: () => void;
}) {
  switch (room.phase) {
    case "left":
      return (
        <RoomPanel title='This tab left the room'>
          <RoomPanelText role='status'>
            {room.notice || "You left the room."}
          </RoomPanelText>
        </RoomPanel>
      );
    case "failed":
      return <Failed room={room} onNamedRoom={onNamedRoom} />;
    case "lookup-failed":
      return (
        <RoomPanel title='Couldn’t open the room'>
          <RoomPanelText role='alert'>{room.lookupError}</RoomPanelText>
        </RoomPanel>
      );
    case "setup":
      return room.consentOnly ? (
        <BeforeTheRoom room={room} />
      ) : (
        <Setup room={room} />
      );
    case "interrupted":
      return (
        <RoomPanel
          title={room.expired ? "Invitation expired" : "Admission interrupted"}
        >
          <ConnectionReport />
          <RoomPanelText role='status'>
            {room.expired
              ? "Ask the person who invited you for a fresh invitation and open it to join."
              : "The connection closed before the room confirmed you. Ask the person who invited you for a new invitation."}
          </RoomPanelText>
        </RoomPanel>
      );
    case "opening":
      return <Opening room={room} onNamedRoom={onNamedRoom} />;
    default:
      return null;
  }
}
