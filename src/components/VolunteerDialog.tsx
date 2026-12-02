import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useHydrated } from "../hooks/useHydrated";
import VolunteerHost from "./VolunteerHost";
import VolunteerGuest from "./VolunteerGuest";
import type { VolunteerGroup } from "./PrivateGroupDialog";
import { PastePrivateCode } from "./VolunteerControls";
import {
  readVolunteerInvite,
  volunteerInviteLink,
  VOLUNTEER_READER_PATH,
  type VolunteerOffer,
} from "../lib/volunteerInvite";
import {
  setVolunteeringAllowed,
  subscribeToVolunteering,
  volunteeringAllowed,
} from "../lib/volunteerPreference";

function incoming(fragment?: string): {
  offer: VolunteerOffer | null;
  invalid: boolean;
} {
  if (fragment) {
    try {
      return { offer: readVolunteerInvite(fragment), invalid: false };
    } catch {
      return { offer: null, invalid: true };
    }
  }
  return { offer: null, invalid: false };
}

export default function VolunteerDialog({
  request,
  groupOpen,
  onIntroduced,
}: {
  request: { fragment?: string };
  groupOpen: boolean;
  onIntroduced: (group: VolunteerGroup) => void;
}) {
  const panel = useRef<HTMLDialogElement>(null);
  const hydrated = useHydrated();
  const enabled = useSyncExternalStore(
    subscribeToVolunteering,
    volunteeringAllowed,
    () => false,
  );
  const [lastRequest, setLastRequest] = useState(request);
  const [{ offer, invalid }, setCard] = useState(() =>
    incoming(request.fragment),
  );
  if (lastRequest !== request) {
    setLastRequest(request);
    if (request.fragment) setCard(incoming(request.fragment));
  }
  useEffect(() => {
    const element = panel.current;
    if (element && !element.open) element.showModal();
  }, [request]);
  return (
    <dialog
      ref={panel}
      className='vol-dialog site-tokens'
      aria-labelledby='vol-dialog-title'
      onClose={() => {
        if (offer) setCard(incoming());
      }}
    >
      <header className='vol-dialog-header'>
        <h2 id='vol-dialog-title'>Volunteer introductions</h2>
        <button
          type='button'
          className='vol-secondary'
          onClick={() => panel.current?.close()}
        >
          Close
        </button>
      </header>
      {offer && groupOpen && (
        <section className='vol-card'>
          <p>
            Keep this tab open for your current group. Open the invitation in
            another tab to meet the other person.
          </p>
          <a
            className='ex-button'
            href={volunteerInviteLink(offer)}
            target='_blank'
            rel='noopener noreferrer'
          >
            Open invitation in a new tab
          </a>
        </section>
      )}
      {offer && !groupOpen && (
        <VolunteerGuest
          key={offer.jobId + offer.role}
          offer={offer}
          onIntroduced={(room) => {
            setCard(incoming());
            panel.current?.close();
            onIntroduced(room);
          }}
          dismiss={() => setCard(incoming())}
        />
      )}
      <section className='vol-card' hidden={Boolean(offer)}>
        <p>
          Help two people exchange encrypted connection details. Once connected,
          they chat directly.
        </p>
        <label className='vol-check vol-opt-in'>
          <input
            type='checkbox'
            role='switch'
            checked={enabled}
            disabled={!hydrated}
            onChange={(event) => setVolunteeringAllowed(event.target.checked)}
          />
          Allow volunteer introductions on this device
        </label>
        {enabled ? (
          <VolunteerHost />
        ) : (
          <p className='vol-note'>
            Off by default. Turning this on lets you create private invitations.
            Your browser starts forwarding only for a pair you invite.
          </p>
        )}
        {invalid && (
          <p className='vol-error' role='alert'>
            This invitation could not be read. Ask the volunteer for a fresh
            link.
          </p>
        )}
        <details className='vol-options' open={invalid || undefined}>
          <summary>Already have an invitation?</summary>
          <PastePrivateCode
            label='Volunteer invitation'
            action='Read invitation on this device'
            problem='This is not a complete p2party volunteer invitation.'
            accept={(input) => {
              setCard({ offer: readVolunteerInvite(input), invalid: false });
            }}
          />
        </details>
      </section>
      <details className='vol-options vol-reader'>
        <summary>Read an invitation offline</summary>
        <p>
          A web visit reveals your address to the website. For a fully offline
          check, save the reader once, open the file and paste the invitation.
          It shows the offer and its expiry. Only connecting can tell you
          whether the volunteer is still there.
        </p>
        <a
          className='blind-secondary'
          href={VOLUNTEER_READER_PATH}
          download='p2party-volunteer-invitation.html'
        >
          Download offline reader
        </a>
        <a
          className='blind-secondary'
          href='/blog/can-browsers-help-peers-reconnect/'
        >
          How volunteer introductions work
        </a>
      </details>
    </dialog>
  );
}
