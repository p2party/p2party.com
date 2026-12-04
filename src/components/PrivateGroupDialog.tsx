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
  rollingInviteExpired,
  rollingInviteLink,
  readRollingInvite,
} from "../lib/rollingGroupInvite";
import type { VolunteerExchange } from "../lib/volunteerTransport";
import type { DynamicGroupInvite } from "../lib/dynamicGroupTransport";
import { CopyPrivateCode, PastePrivateCode } from "./VolunteerControls";
import PrivateGroupSession from "./PrivateGroupSession";
import RollingPrivateGroup, {
  type PrivateGroupLeaveRef,
} from "./RollingPrivateGroup";
import { resolveRoomLookup } from "../hooks/useRoomLookup";
import { lookupConsent } from "../lib/roomLookup";
import { introductionLookupConsent } from "../lib/introductionLookup";
import { roomConfiguration } from "../lib/roomConnection";
import {
  operatorConsent,
  savedOperators,
  type OperatorPair,
} from "../lib/introductionOperators";
import {
  openPrivateGroupHost,
  previewPrivateGroup,
} from "../lib/openPrivateGroup";
import { acceptServerTerms } from "../lib/serverNotice";

// Share the existing lazy room entry so a cached preference never adds a cold route request.
// eslint-disable-next-line react-refresh/only-export-components
export async function previewRoomLookup(pair?: OperatorPair) {
  const { policy, selected, afterIntroduction } = await resolveRoomLookup(
    roomConfiguration("blind", {
      service: pair ? { kind: "operators", operators: pair } : undefined,
    }),
  );
  return {
    session: { policy, selected, afterIntroduction },
    consent: selected
      ? lookupConsent(selected)
      : afterIntroduction
        ? [introductionLookupConsent(afterIntroduction)]
        : [],
  };
}

export { default as IntroductionOperatorSettings } from "./IntroductionOperatorSettings";

/** What Create shows and does, loaded with the room dialog it opens. */
// eslint-disable-next-line react-refresh/only-export-components
export async function prepareRoomCreation() {
  const operators = savedOperators()?.operators;
  const preview = await previewPrivateGroup(operators);
  return {
    introducers: operators?.map(({ name, origin, store }) => ({
      name,
      origin,
      store,
    })),
    lookupName: preview.session.selected?.name,
    /** The agreement beside Create covers every server this room uses. */
    open() {
      for (const endpoint of new Set([
        ...(operators
          ? [
              ...operators.flatMap((p) => [p.origin, p.store]),
              operatorConsent(operators),
            ]
          : []),
        ...preview.consent,
      ]))
        acceptServerTerms(endpoint);
      openPrivateGroupHost(false, false, preview.session);
    },
  };
}
export type RoomCreation = Awaited<ReturnType<typeof prepareRoomCreation>>;

export interface VolunteerGroup {
  channel: VolunteerExchange;
  offer?: DynamicGroupInvite;
}

function GroupPanel({
  onDismiss,
  onNamedRoom,
  guest = false,
  children,
}: {
  onDismiss: () => void;
  onNamedRoom?: () => void;
  /** A visitor sees whose room they are joining until they are in it. */
  guest?: boolean;
  children: (
    setActive: (active: boolean) => void,
    leaveAction: PrivateGroupLeaveRef,
    namedRoomAction: ReactNode,
    setInviter: (name: string) => void,
  ) => ReactNode;
}) {
  const panel = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [active, setActive] = useState(false);
  const [inviter, setInviter] = useState("");
  const [leaving, setLeaving] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const pendingLeave = useRef(false);
  const leaveAction = useRef<(() => Promise<void>) | null>(null);
  const dismiss = async (after = "") => {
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
    panel.current?.close(after);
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
      onClose={(event) => {
        if (event.target !== event.currentTarget) return;
        onDismiss();
        if (event.currentTarget.returnValue === "named") onNamedRoom?.();
      }}
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        const open = event.currentTarget.querySelector<HTMLDetailsElement>(
          ".group-room-disclosure[open]",
        );
        if (open) {
          open.open = false;
          open.querySelector("summary")?.focus({ preventScroll: true });
        } else void dismiss();
      }}
    >
      <header className='vol-dialog-header'>
        <h2 id='private-group-title' ref={heading} tabIndex={-1}>
          {!guest || active
            ? "Your room"
            : inviter
              ? `Join ${inviter}’s room`
              : "Join this room"}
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
                : "Leave room"}
        </button>
      </header>
      {leaving && (
        <p role='status' className='vol-note'>
          Letting the room know you’re leaving…
        </p>
      )}
      {unconfirmed && active && (
        <p role='status' className='vol-note'>
          The room hasn’t confirmed that you left. Keeping this window open
          gives the others time to reconnect. You can also leave now.
        </p>
      )}
      <div inert={leaving}>
        {children(
          setActive,
          leaveAction,
          onNamedRoom && (
            <button
              type='button'
              className='vol-secondary'
              onClick={() => void dismiss("named")}
            >
              Use words and a PIN instead (our server will see who joins)
            </button>
          ),
          setInviter,
        )}
      </div>
    </dialog>
  );
}

export function PrivateGroupHostDialog({
  onDismiss,
  onNamedRoom,
  namedRoom = false,
  offline = false,
  configure = offline,
  initialLookup,
  handoff,
  volunteer,
}: {
  onDismiss: () => void;
  onNamedRoom?: () => void;
  namedRoom?: boolean;
  offline?: boolean;
  configure?: boolean;
  initialLookup?: import("../lib/roomLookup").RoomLookupSession;
  handoff?: GroupHandoff;
  volunteer?: VolunteerGroup;
}) {
  return (
    <GroupPanel
      onNamedRoom={onNamedRoom}
      onDismiss={() => {
        volunteer?.channel.close();
        onDismiss();
      }}
    >
      {(setActive, leaveAction, namedRoomAction) => (
        <RollingPrivateGroup
          namedRoom={namedRoom}
          offline={offline}
          startOnOpen={!configure}
          initialLookup={initialLookup}
          handoff={handoff}
          volunteer={volunteer}
          offer={volunteer?.offer}
          setActive={setActive}
          leaveAction={leaveAction}
          namedRoomAction={namedRoomAction}
        />
      )}
    </GroupPanel>
  );
}

export function PrivateGroupGuestDialog({
  fragment,
  onDismiss,
  onNamedRoom,
  offline = false,
}: {
  fragment?: string;
  onDismiss: () => void;
  onNamedRoom?: () => void;
  offline?: boolean;
}) {
  return (
    <GroupPanel onDismiss={onDismiss} onNamedRoom={onNamedRoom} guest>
      {(setActive, leaveAction, namedRoomAction, setInviter) => (
        <GuestEntry
          key={fragment}
          fragment={fragment}
          offline={offline}
          setActive={setActive}
          leaveAction={leaveAction}
          namedRoomAction={namedRoomAction}
          setInviter={setInviter}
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
  namedRoomAction,
  setInviter,
}: {
  fragment?: string;
  offline: boolean;
  setActive: (active: boolean) => void;
  leaveAction: PrivateGroupLeaveRef;
  namedRoomAction?: ReactNode;
  setInviter: (name: string) => void;
}) {
  type Invitation =
    | { v1: GroupInvite }
    | { rolling: DynamicGroupInvite }
    | { blind: GroupEntry }
    | "retired";
  const read = (value: string): Invitation => {
    const input = privateGroupInviteFragment(value);
    if (!input) throw Error("Paste the complete invitation.");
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
  const inviter =
    offer && offer !== "retired" && "rolling" in offer
      ? offer.rolling.coordinator.name
      : "";
  useEffect(() => {
    if (inviter) setInviter(inviter);
  }, [inviter, setInviter]);
  if (offer === "retired") return <RetiredInvitation />;
  if (offer && "blind" in offer)
    return (
      <RollingPrivateGroup
        entry={offer.blind}
        namedRoomAction={namedRoomAction}
        startOnOpen
        setActive={setActive}
        leaveAction={leaveAction}
      />
    );
  if (offer && "rolling" in offer) {
    if (!offline && rollingInviteExpired(offer.rolling))
      return (
        <section className='vol-card'>
          <h3>This invitation has expired</h3>
          <p>Ask the person who sent it for a new room link.</p>
        </section>
      );
    if (!offline)
      return (
        <section className='vol-card'>
          <h3>This invitation opens in the offline app</h3>
          <p>Ask for a room link instead, or open it in the offline app.</p>
          <div className='flex flex-wrap items-center gap-3'>
            <CopyPrivateCode
              value={rollingInviteLink(offer.rolling)}
              label='Copy invitation'
            />
            <a
              className='vol-secondary'
              href='/downloads/private-group.html'
              download='private-group.html'
            >
              Download the offline app
            </a>
          </div>
        </section>
      );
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
      <h3>Open an invitation</h3>
      <p>Paste the invitation you were sent. It is read on this device.</p>
      {fragment && (
        <p className='vol-error' role='alert'>
          This invitation could not be read. Ask for the complete link.
        </p>
      )}
      <PastePrivateCode
        label='Invitation'
        action='Read invitation'
        problem='Paste the complete invitation you were sent.'
        accept={(value) => setOffer(read(value))}
      />
    </section>
  );
}

function RetiredInvitation() {
  return (
    <section className='vol-card'>
      <h3>This invitation uses an older room format</h3>
      <p>Ask the person who sent it to start a new room and invite you.</p>
    </section>
  );
}
