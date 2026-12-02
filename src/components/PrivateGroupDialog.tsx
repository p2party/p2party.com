import { useEffect, useRef, useState, type ReactNode } from "react";
import { readGroupInvite, type GroupInvite } from "../lib/privateGroupInvite";
import {
  BLIND_GROUP_INVITE_PREFIX,
  privateGroupInviteFragment,
} from "../lib/privateGroupInviteRoute";
import { readGroupEntry, type GroupEntry } from "../lib/groupIntroduction";
import type { GroupHandoff } from "../lib/groupReload";
import {
  isRollingInvite,
  isRetiredRollingInvite,
  readRollingInvite,
} from "../lib/rollingGroupInvite";
import type { VolunteerExchange } from "../lib/volunteerTransport";
import type { DynamicGroupInvite } from "../lib/dynamicGroupTransport";
import { PastePrivateCode } from "./VolunteerControls";
import PrivateGroupSession from "./PrivateGroupSession";
import RollingPrivateGroup, {
  type PrivateGroupLeaveRef,
} from "./RollingPrivateGroup";

export interface VolunteerGroup {
  channel: VolunteerExchange;
  offer?: DynamicGroupInvite;
  lookup: boolean;
}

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
  const [unconfirmed, setUnconfirmed] = useState(false);
  const pendingLeave = useRef(false);
  const leaveAction = useRef<(() => Promise<void>) | null>(null);
  const dismiss = async () => {
    if (pendingLeave.current) return;
    pendingLeave.current = true;
    if (active && leaveAction.current && !unconfirmed) {
      setLeaving(true);
      try {
        await leaveAction.current();
      } catch {
        pendingLeave.current = false;
        setLeaving(false);
        setUnconfirmed(true);
        return;
      }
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
          {leaving
            ? "Leaving…"
            : !active
              ? "Close"
              : unconfirmed
                ? "Leave now"
                : "Leave group"}
        </button>
      </header>
      {leaving && (
        <p role='status' className='vol-note'>
          Letting the group know you’re leaving…
        </p>
      )}
      {unconfirmed && active && (
        <p role='status' className='vol-note'>
          The group hasn’t confirmed your departure. Keeping this window open
          gives the others time to reconnect. You can also leave now.
        </p>
      )}
      <div inert={leaving}>{children(setActive, leaveAction)}</div>
    </dialog>
  );
}

export function PrivateGroupHostDialog({
  onDismiss,
  namedRoom = false,
  offline = false,
  configure = offline,
  handoff,
  volunteer,
}: {
  onDismiss: () => void;
  namedRoom?: boolean;
  offline?: boolean;
  configure?: boolean;
  handoff?: GroupHandoff;
  volunteer?: VolunteerGroup;
}) {
  return (
    <GroupPanel
      onDismiss={() => {
        volunteer?.channel.close();
        onDismiss();
      }}
    >
      {(setActive, leaveAction) => (
        <RollingPrivateGroup
          namedRoom={namedRoom}
          offline={offline}
          startOnOpen={!configure}
          handoff={handoff}
          volunteer={volunteer}
          offer={volunteer?.offer}
          setActive={setActive}
          leaveAction={leaveAction}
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
  type Invitation =
    | { v1: GroupInvite }
    | { rolling: DynamicGroupInvite }
    | { blind: GroupEntry }
    | "retired";
  const read = (value: string): Invitation => {
    const input = privateGroupInviteFragment(value);
    if (!input) throw Error("Paste the complete private group invitation.");
    if (input.startsWith("#" + BLIND_GROUP_INVITE_PREFIX)) {
      if (offline) throw Error("Hosted invitations open on p2party.com.");
      return { blind: readGroupEntry(input) };
    }
    if (isRetiredRollingInvite(input)) return "retired";
    return isRollingInvite(input)
      ? { rolling: readRollingInvite(input) }
      : { v1: readGroupInvite(input) };
  };
  const [offer, setOffer] = useState<Invitation | null>(() => {
    if (!fragment) return null;
    try {
      return read(fragment);
    } catch {
      return null;
    }
  });
  if (offer === "retired") return <RetiredInvitation />;
  if (offer && "blind" in offer)
    return (
      <RollingPrivateGroup
        entry={offer.blind}
        startOnOpen={offer.blind.service?.kind !== "custom"}
        setActive={setActive}
        leaveAction={leaveAction}
      />
    );
  if (offer && "rolling" in offer) {
    return (
      <RollingPrivateGroup
        offer={offer.rolling}
        offline={offline}
        setActive={setActive}
        leaveAction={leaveAction}
      />
    );
  }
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

function RetiredInvitation() {
  return (
    <section className='vol-card'>
      <h3>This invitation uses an older room format</h3>
      <p>
        Ask the person who sent it to start a new private group and invite you.
      </p>
    </section>
  );
}
