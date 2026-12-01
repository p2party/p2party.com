import { useEffect, useRef, useState, type ReactNode } from "react";
import { readGroupInvite, type GroupInvite } from "../lib/privateGroupInvite";
import {
  isRollingInvite,
  readRollingInvite,
} from "../lib/privateGroupInviteV2";
import type { DynamicGroupInvite } from "../lib/dynamicGroupTransport";
import { PastePrivateCode } from "./VolunteerControls";
import PrivateGroupSession from "./PrivateGroupSession";
import RollingPrivateGroup, {
  type PrivateGroupLeaveRef,
} from "./RollingPrivateGroup";

function GroupPanel({
  onDismiss,
  children,
}: {
  onDismiss: () => void;
  children: (
    setActive: (active: boolean) => void,
    leaveAction: PrivateGroupLeaveRef,
  ) => ReactNode;
}) {
  const panel = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [active, setActive] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const pendingLeave = useRef(false);
  const leaveAction = useRef<(() => Promise<void>) | null>(null);
  const dismiss = async () => {
    if (pendingLeave.current) return;
    pendingLeave.current = true;
    if (active && leaveAction.current) {
      setLeaving(true);
      // The transport bounds its final acknowledgements before closing.
      await leaveAction.current().catch(() => undefined);
    }
    panel.current?.close();
  };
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
      onCancel={(event) => {
        event.preventDefault();
        void dismiss();
      }}
    >
      <header className='vol-dialog-header'>
        <h2 id='private-group-title' ref={heading} tabIndex={-1}>
          Private group
        </h2>
        <button
          type='button'
          className='vol-secondary'
          disabled={leaving}
          onClick={() => void dismiss()}
        >
          {leaving ? "Leaving…" : active ? "Leave group" : "Close"}
        </button>
      </header>
      <div inert={leaving}>{children(setActive, leaveAction)}</div>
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
  const [hosted, setHosted] = useState(false);
  return (
    <GroupPanel onDismiss={onDismiss}>
      {(setActive, leaveAction) =>
        hosted ? (
          <PrivateGroupSession
            namedRoom={namedRoom}
            offline={offline}
            setActive={setActive}
          />
        ) : (
          <RollingPrivateGroup
            namedRoom={namedRoom}
            offline={offline}
            setActive={setActive}
            leaveAction={leaveAction}
            openHosted={() => setHosted(true)}
          />
        )
      }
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
      {(setActive, leaveAction) => (
        <GuestEntry
          key={fragment}
          fragment={fragment}
          offline={offline}
          setActive={setActive}
          leaveAction={leaveAction}
        />
      )}
    </GroupPanel>
  );
}

function GuestEntry({
  fragment,
  offline,
  setActive,
  leaveAction,
}: {
  fragment?: string;
  offline: boolean;
  setActive: (active: boolean) => void;
  leaveAction: PrivateGroupLeaveRef;
}) {
  const read = (
    input: string,
  ): { v1: GroupInvite } | { v2: DynamicGroupInvite } =>
    isRollingInvite(input)
      ? { v2: readRollingInvite(input) }
      : { v1: readGroupInvite(input) };
  const [offer, setOffer] = useState<
    { v1: GroupInvite } | { v2: DynamicGroupInvite } | null
  >(() => {
    if (!fragment) return null;
    try {
      return read(fragment);
    } catch {
      return null;
    }
  });
  if (offer && "v2" in offer)
    return (
      <RollingPrivateGroup
        offer={offer.v2}
        offline={offline}
        setActive={setActive}
        leaveAction={leaveAction}
      />
    );
  if (offer && "v1" in offer)
    return (
      <PrivateGroupSession
        offer={offer.v1}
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
        accept={(value) => setOffer(read(value))}
      />
    </section>
  );
}
