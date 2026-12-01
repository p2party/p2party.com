import { useEffect, useRef, useState, type ReactNode } from "react";
import { readGroupInvite, type GroupInvite } from "../lib/privateGroupInvite";
import { PastePrivateCode } from "./VolunteerControls";
import PrivateGroupSession from "./PrivateGroupSession";

function GroupPanel({
  onDismiss,
  children,
}: {
  onDismiss: () => void;
  children: (setActive: (active: boolean) => void) => ReactNode;
}) {
  const panel = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [active, setActive] = useState(false);
  useEffect(() => {
    if (!panel.current?.open) {
      panel.current?.showModal();
      heading.current?.focus({ preventScroll: true });
    }
  }, []);
  return (
    <dialog
      ref={panel}
      className='vol-dialog site-tokens'
      aria-labelledby='private-group-title'
      onClose={onDismiss}
    >
      <header className='vol-dialog-header'>
        <h2 id='private-group-title' ref={heading} tabIndex={-1}>
          Private group
        </h2>
        <button
          type='button'
          className='vol-secondary'
          onClick={() => panel.current?.close()}
        >
          {active ? "Leave group" : "Close"}
        </button>
      </header>
      {children(setActive)}
    </dialog>
  );
}

export function PrivateGroupHostDialog({
  onDismiss,
  namedRoom = false,
  offline = false,
}: {
  onDismiss: () => void;
  namedRoom?: boolean;
  offline?: boolean;
}) {
  return (
    <GroupPanel onDismiss={onDismiss}>
      {(setActive) => (
        <PrivateGroupSession
          namedRoom={namedRoom}
          offline={offline}
          setActive={setActive}
        />
      )}
    </GroupPanel>
  );
}

export function PrivateGroupGuestDialog({
  fragment,
  onDismiss,
  offline = false,
}: {
  fragment?: string;
  onDismiss: () => void;
  offline?: boolean;
}) {
  return (
    <GroupPanel onDismiss={onDismiss}>
      {(setActive) => (
        <GuestEntry
          key={fragment}
          fragment={fragment}
          offline={offline}
          setActive={setActive}
        />
      )}
    </GroupPanel>
  );
}

function GuestEntry({
  fragment,
  offline,
  setActive,
}: {
  fragment?: string;
  offline: boolean;
  setActive: (active: boolean) => void;
}) {
  const [offer, setOffer] = useState<GroupInvite | null>(() => {
    if (!fragment) return null;
    try {
      return readGroupInvite(fragment);
    } catch {
      return null;
    }
  });
  if (offer)
    return (
      <PrivateGroupSession
        offer={offer}
        offline={offline}
        setActive={setActive}
      />
    );
  return (
    <section className='vol-card'>
      <h3>Read a private group invitation</h3>
      <p>
        Paste the invitation your host shared with you privately. Reading it
        stays on this device.
      </p>
      {fragment && (
        <p className='vol-error' role='alert'>
          This invitation could not be read. Ask the host for the complete link.
        </p>
      )}
      <PastePrivateCode
        label='Private group invitation'
        action='Read invitation'
        problem='Paste a complete private group invitation from your host.'
        accept={(value) => setOffer(readGroupInvite(value))}
      />
    </section>
  );
}
