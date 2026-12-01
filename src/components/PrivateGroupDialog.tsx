import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { readGroupInvite, type GroupInvite } from "../lib/privateGroupInvite";
import {
  isRollingInvite,
  readRollingInvite,
  rollingInviteExpired,
  rollingInviteLink,
  type LegacyRollingInvite,
  type RollingInvite,
} from "../lib/rollingGroupInvite";
import { relayOnly, onRoomConnection } from "../lib/roomConnection";
import { CopyPrivateCode, PastePrivateCode } from "./VolunteerControls";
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
}: {
  onDismiss: () => void;
  namedRoom?: boolean;
  offline?: boolean;
}) {
  return (
    <GroupPanel onDismiss={onDismiss}>
      {(setActive, leaveAction) => (
        <RollingPrivateGroup
          namedRoom={namedRoom}
          offline={offline}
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
  const read = (
    input: string,
  ): { v1: GroupInvite } | { rolling: RollingInvite } =>
    isRollingInvite(input)
      ? { rolling: readRollingInvite(input) }
      : { v1: readGroupInvite(input) };
  const [offer, setOffer] = useState<
    { v1: GroupInvite } | { rolling: RollingInvite } | null
  >(() => {
    if (!fragment) return null;
    try {
      return read(fragment);
    } catch {
      return null;
    }
  });
  if (offer && "rolling" in offer) {
    if (offer.rolling.version === 2)
      return <LegacyInvitation invite={offer.rolling} offline={offline} />;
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

function LegacyInvitation({
  invite,
  offline,
}: {
  invite: LegacyRollingInvite;
  offline: boolean;
}) {
  const [expired, setExpired] = useState(() => rollingInviteExpired(invite));
  const [allowOnce, setAllowOnce] = useState(false);
  const relay = useSyncExternalStore(
    onRoomConnection,
    () => !offline && relayOnly(),
    () => false,
  );
  useEffect(() => {
    const timer = setTimeout(
      () => setExpired(Date.now() >= invite.expiresAt),
      Math.min(2_147_483_647, Math.max(0, invite.expiresAt - Date.now())),
    );
    return () => clearTimeout(timer);
  }, [invite.expiresAt]);
  return (
    <section className='vol-card'>
      <h3>
        {expired ? "Invitation expired" : "This group uses an earlier client"}
      </h3>
      {expired ? (
        <p>Ask the person who invited you to send a fresh invitation.</p>
      ) : (
        <>
          <p>
            To join this existing group, open the version 2 group file and paste
            this invitation. You can also ask the inviter to start a new group
            with the current client.
          </p>
          <CopyPrivateCode
            value={rollingInviteLink(invite)}
            label='Copy invitation'
          />
          {!offline && (
            <>
              {relay && (
                <label className='vol-check'>
                  <input
                    type='checkbox'
                    checked={allowOnce}
                    onChange={(e) => setAllowOnce(e.target.checked)}
                  />
                  Allow a direct connection for this invitation. The older file
                  cannot read your Relay only setting.
                </label>
              )}
              {(!relay || allowOnce) && (
                <a
                  className='blind-secondary'
                  download='p2party-private-group-v2.html'
                  href='/downloads/private-group-v2.html'
                  onClick={(e) => {
                    if (relayOnly() && !allowOnce) e.preventDefault();
                  }}
                >
                  Download compatible group client
                </a>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
