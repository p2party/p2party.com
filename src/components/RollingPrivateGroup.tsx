import {
  beginConnectionTimeline,
  openConnectionInvitation,
} from "../lib/connectionTimeline";
import { ConnectionReport } from "./VolunteerControls";
import IntroductionOperatorSettings from "./IntroductionOperatorSettings";
import { operatorConsent, savedOperators } from "../lib/introductionOperators";
import { verifyOperators } from "../lib/verifyIntroductionOperators";
import { RoomAgreement } from "./alerts/ServerNotice";
import {
  useInvitationConsent,
  useServerNotices,
} from "../hooks/useServerNotice";
import {
  hasServerConsent,
  currentInvitationGeneration,
  startInvitationGeneration,
  rememberJoinedInvitation,
} from "../lib/serverNotice";
import {
  IntroductionError,
  type ConnectionProblem,
} from "../lib/inviteProblems";
import type { VolunteerGroup } from "./PrivateGroupDialog";
import { openVolunteerSettings } from "../lib/openVolunteerSettings";
import { PrivateGroupSharing } from "./PrivateGroupSharing";
import {
  memo,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useEffectEvent,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
  type ReactNode,
} from "react";
import {
  DEFAULT_STUN_URLS,
  onRoomConnection,
  roomConfiguration,
  requiresDirectConsent,
  inviterOnlyPreference,
  type BlindService,
} from "../lib/roomConnection";
import { displayFileName } from "../lib/roomAttachment";
import { dailyAllowanceReset } from "../lib/hostedBlindChat";
import {
  groupEntryLink,
  groupLookupBinding,
  enterGroup,
  privateGroupServers,
  expiredGroupEntry,
  reusableGroupEntry,
  listenForGuest,
  newGroupEntry,
  protectGroupEntry,
  introductionContact,
  type GroupEntry,
} from "../lib/groupIntroduction";
import { GroupReload, type GroupHandoff } from "../lib/groupReload";
import {
  PrivateGroupChatHistory,
  type GroupChatMessage,
} from "../lib/privateGroupChatHistory";
import {
  ROLLING_TEXT_BYTES,
  rollingDisplayName,
} from "../lib/rollingGroupRecords";
import {
  readRollingReply,
  rollingInviteExpired,
  rollingInviteLink,
  rollingLookupBinding,
  rollingReplyText,
} from "../lib/rollingGroupInvite";
import { useRoomLookup } from "../hooks/useRoomLookup";
import { introductionLookupConsent } from "../lib/introductionLookup";
import {
  automaticLookup,
  confirmRoomLookup,
  confirmedIntroductionUrls,
  roomLookupHints,
  selectRoomLookup,
  lookupConsent,
  lookupFields,
  readLookupHint,
  type RoomLookupPolicy,
  type RoomLookupSession,
} from "../lib/roomLookup";
import { verifyRoomLookup } from "../lib/roomLookupAuthority";
import type { ServerDescriptor } from "p2party/session";
import type {
  createDynamicGroup,
  DynamicGroupContact,
  DynamicGroupInvite,
  DynamicGroupState,
} from "../lib/dynamicGroupTransport";
import { CopyPrivateCode, PastePrivateCode } from "./VolunteerControls";
import PrivateGroupMessages, {
  GROUP_HISTORY_LIMIT,
} from "./PrivateGroupMessages";

const IntroductionOptions = lazy(() => import("./BlindIntroductionSetup"));

type Session = Awaited<ReturnType<typeof createDynamicGroup>>;
export type PrivateGroupLeaveRef = RefObject<(() => Promise<void>) | null>;
const label = (member: DynamicGroupContact) =>
  member.name || "Member " + member.identity.slice(-8);
const clockTime = (time: number) => new Date(time).toLocaleTimeString();
type ChatState = DynamicGroupState & {
  names: ReadonlyMap<string, string>;
  directIds: ReadonlySet<string>;
  relayedIds: ReadonlySet<string>;
};

function rosterNames(
  members: readonly DynamicGroupContact[],
): Map<string, string> {
  const counts = new Map<string, number>();
  for (const member of members) {
    const name = label(member);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const names = new Map<string, string>();
  for (const member of members) {
    const name = label(member);
    names.set(
      member.identity,
      counts.get(name) === 1 ? name : name + " · " + member.identity.slice(-8),
    );
  }
  return names;
}
const readableLabel = (identity: string, state: ChatState | null) =>
  state?.names.get(identity) ?? "Member " + identity.slice(-8);

const GroupRoster = memo(function GroupRoster({
  state,
  ownId,
}: {
  state: ChatState;
  ownId: string;
}) {
  return (
    <ul
      aria-label='Group members'
      data-membership-epoch={state.epoch}
      className='grid gap-1'
    >
      {state.members.map((member) => (
        <li key={member.identity}>
          {readableLabel(member.identity, state)}
          {member.identity === ownId ? " · You" : ""}
        </li>
      ))}
    </ul>
  );
});

const GroupConnections = memo(function GroupConnections({
  state,
  ownId,
  web,
}: {
  state: ChatState;
  ownId: string;
  web: boolean;
}) {
  const { members } = state;
  return (
    <details className='vol-options'>
      <summary>Connection details</summary>
      <p className='vol-note'>
        Members check who sent each message and confirm when it arrives. When
        two members need help reaching each other, another person in the group
        can pass it on.
      </p>
      <ul aria-label='Member connections'>
        {members
          .filter((m) => m.identity !== ownId)
          .map((m) => (
            <li key={m.identity}>
              {readableLabel(m.identity, state)} ·{" "}
              {state.directIds.has(m.identity)
                ? "Direct"
                : state.relayedIds.has(m.identity)
                  ? "Via coordinator"
                  : "Waiting for connection"}
            </li>
          ))}
      </ul>
      {state.standbyReady && (
        <p className='vol-note'>
          This browser is prepared for the person managing invitations to leave.
        </p>
      )}
      {state.standbyReady && state.standby && (
        <p className='vol-note'>
          <span aria-label='Prepared successor'>
            {readableLabel(state.standby, state)}
          </span>{" "}
          is first in line to manage invitations.
        </p>
      )}
      {web && (
        <button
          type='button'
          className='vol-secondary'
          onClick={openVolunteerSettings}
        >
          Volunteer introductions
        </button>
      )}
    </details>
  );
});

function invitationBindings(
  entry: GroupEntry | undefined,
  scopes: string,
  operatorScope?: string,
) {
  if (!entry) return;
  const link = groupEntryLink(entry);
  const priorServers = JSON.parse(scopes) as string[];
  // The deployed D20 records included the configured route in their digest.
  // Both old spellings describe this exact invitation, without granting a new operator.
  const old = [[], DEFAULT_STUN_URLS].map((urls) =>
    JSON.stringify([
      "p2party/member-invitation-consent/v1",
      link,
      JSON.stringify([
        ...priorServers,
        ...urls,
        ...(operatorScope ? [operatorScope] : []),
      ]),
    ]),
  );
  return [
    JSON.stringify(["p2party/member-invitation-consent/v2", link]),
    ...old,
  ];
}

export default function RollingPrivateGroup({
  offer,
  entry,
  handoff,
  initialLookup,
  volunteer,
  namedRoom = false,
  offline = false,
  startOnOpen = false,
  setActive,
  leaveAction,
  namedRoomAction,
}: {
  offer?: DynamicGroupInvite;
  entry?: GroupEntry;
  handoff?: GroupHandoff;
  initialLookup?: RoomLookupSession;
  volunteer?: VolunteerGroup;
  namedRoom?: boolean;
  offline?: boolean;
  startOnOpen?: boolean;
  setActive: (active: boolean) => void;
  leaveAction: PrivateGroupLeaveRef;
  namedRoomAction?: ReactNode;
}) {
  const [name, setName] = useState("");
  const [config, setConfig] = useState(() => {
    const discovery =
      handoff?.discovery ??
      (offline || offer || volunteer ? "exchange" : "blind");
    const savedRecovery = handoff?.recovery ?? entry?.recovery;
    return roomConfiguration(discovery, {
      ...(savedRecovery === undefined
        ? {}
        : { recovery: savedRecovery ? "blind" : "peers" }),
      lookup:
        (entry?.authority?.lookup ?? entry?.lookup ?? offer?.lookup)?.policy
          .mode === "never"
          ? false
          : (handoff?.lookup ?? (!offline && (!volunteer || !!offer?.lookup))),
      inviterOnly: handoff?.inviterOnly ?? inviterOnlyPreference(),
      service:
        handoff?.custom ??
        (entry?.service?.kind === "custom" ||
        entry?.service?.kind === "operators"
          ? entry.service
          : !offline && !entry && !offer && !handoff && !volunteer
            ? savedOperators()
            : undefined),
    });
  });
  const { discovery, lookup: networkHelp, inviterOnly } = config;
  const recovery = config.recovery === "blind";
  const invited = !!(entry || handoff);
  const route = useMemo(() => {
    const blind = config.discovery === "blind" || config.recovery === "blind";
    const servers = !offline && blind ? privateGroupServers(config) : [];
    const operators =
      blind && config.service?.kind === "operators"
        ? config.service.operators
        : undefined;
    const operatorScope = operators ? operatorConsent(operators) : undefined;
    return {
      servers,
      operators,
      introductionConsent: operatorScope
        ? [...servers, operatorScope]
        : servers,
      bindings: invitationBindings(
        entry,
        JSON.stringify(servers),
        operatorScope,
      ),
    };
  }, [entry, config, offline]);
  const { servers, operators, introductionConsent, bindings } = route;
  const savedInvitation = useInvitationConsent(
    bindings,
    entry?.authority?.anchor,
  );
  const needsInvitationTap = !!entry && savedInvitation.status !== "accepted";
  const [hostLookup, setHostLookup] =
    useState<RoomLookupPolicy>(automaticLookup);
  const [inspected, setInspected] = useState<ServerDescriptor>();
  const signedLookup =
    entry?.authority?.lookup ?? entry?.lookup ?? offer?.lookup;
  const verifyLookup = useMemo(() => {
    if (!signedLookup) return;
    if (entry)
      return () =>
        verifyRoomLookup(
          entry.coordinator,
          groupLookupBinding(entry),
          signedLookup,
        );
    if (offer)
      return () =>
        verifyRoomLookup(
          offer.coordinator.identity,
          rollingLookupBinding(offer),
          signedLookup,
        );
  }, [entry, offer, signedLookup]);
  const lookup = useRoomLookup(
    config,
    signedLookup?.policy ?? hostLookup,
    savedInvitation.status === "accepted",
    handoff?.lookupSession ?? initialLookup,
    inspected,
    verifyLookup,
    savedInvitation.checking,
  );
  const selectedLookup = lookup?.selected;
  const afterIntroduction =
    !volunteer && !offer && !offline ? lookup?.afterIntroduction : undefined;
  const needsServerConsent =
    invited || !!operators || (!!volunteer && !!selectedLookup);
  const consent = [
    ...introductionConsent,
    ...(selectedLookup ? lookupConsent(selectedLookup) : []),
    ...(afterIntroduction
      ? [introductionLookupConsent(afterIntroduction)]
      : []),
  ];
  const { acknowledged, acknowledge } = useServerNotices(consent);
  const sessionLookup = useRef<RoomLookupSession | undefined>(undefined);
  const getService = useRef(config.service);
  const chooseService = useCallback((service?: BlindService) => {
    getService.current = service;
    setConfig((previous) => ({
      ...previous,
      service,
      recovery: service?.kind === "custom" ? "peers" : previous.recovery,
    }));
  }, []);
  const vault = useRef<GroupReload | undefined>(undefined);
  const [canRestore, setCanRestore] = useState(false);
  const resumingFile = useRef<AbortController | null>(null);
  const [resumedBytes, setResumedBytes] = useState<number | null>(null);
  const [invitation, setInvitation] = useState<GroupEntry | null>(null);
  const [step, setStep] = useState("");
  const [problem, setProblem] = useState<ConnectionProblem>();
  const introduction = useRef<AbortController | null>(null);
  const operatorCheck = useRef<AbortController | null>(null);
  const isGuest = !!(offer || entry);
  useEffect(() => {
    openConnectionInvitation("members");
  }, [offer, entry]);
  const restrictDirect = (isGuest || !!handoff) && inviterOnly;
  const confirmHostChange = !!entry?.authority && inviterOnly;
  const autoStart = startOnOpen && !confirmHostChange;
  const choiceId = useId();
  const [allowDirectOnce, setAllowDirectOnce] = useState(false);
  const needsDirectConsent = useSyncExternalStore(
    onRoomConnection,
    () => !offline && requiresDirectConsent(),
    () => false,
  );
  const [starting, setStarting] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [startFailure, setStartFailure] = useState("");
  const [notice, setNotice] = useState("");
  const [handoffHost, setHandoffHost] = useState<string | null>(null);
  const [own, setOwn] = useState<DynamicGroupContact | null>(null);
  const [snapshot, setSnapshot] = useState<ChatState | null>(null);
  const [pending, setPending] = useState<DynamicGroupInvite | null>(null);
  const [busy, setBusy] = useState(false);
  const [admitting, setAdmitting] = useState(false);
  const [guestReply, setGuestReply] = useState("");
  const [expired, setExpired] = useState(false);
  const [log] = useState(() => new PrivateGroupChatHistory());
  const [receiving, setReceiving] = useState<Record<string, string>>({});
  const [messageCount, setMessageCount] = useState(0);
  const [olderStart, setOlderStart] = useState<number | null>(null);
  const newestStart = Math.max(0, messageCount - GROUP_HISTORY_LIMIT);
  const start = olderStart ?? newestStart;
  const end = Math.min(messageCount, start + GROUP_HISTORY_LIMIT);
  const visibleMessages = useMemo(
    () => log.window(start, end),
    [log, start, end],
  );
  const session = useRef<Session | null>(null);
  const [heldVerifiedEdge, setHeldVerifiedEdge] = useState(false);
  useImperativeHandle(
    leaveAction,
    () => async () => {
      await session.current?.leave();
    },
    [],
  );
  const version = useRef(0);
  const latest = useRef<ChatState | null>(null);
  const working = useRef(false);
  const clearHistory = useCallback(() => {
    log.clear();
    setMessageCount(0);
    setOlderStart(null);
    setReceiving({});
  }, [log]);
  const stop = useCallback(
    (keep = false) => {
      version.current++;
      operatorCheck.current?.abort();
      introduction.current?.abort();
      const handle = session.current;
      session.current = null;
      handle?.close();
      if (handle || working.current) volunteer?.channel.close();
      resumingFile.current?.abort();
      vault.current?.close(keep);
      vault.current = undefined;
      latest.current = null;
      clearHistory();
    },
    [clearHistory, volunteer],
  );
  const sessionGeneration = useRef<string | null>(null);
  const saveTab = useEffectEvent(() => {
    if (
      !sessionGeneration.current ||
      currentInvitationGeneration() !== sessionGeneration.current
    )
      return false;
    const state = session.current?.checkpoint();
    return !!(
      state &&
      vault.current?.handoff({
        state,
        consentGeneration: sessionGeneration.current,
        discovery,
        recovery,
        lookup: networkHelp,
        lookupSession: sessionLookup.current,
        inviterOnly,
        namedRoom,
        custom:
          config.service?.kind === "custom" ||
          config.service?.kind === "operators"
            ? config.service
            : undefined,
      })
    );
  });
  useEffect(() => {
    const renew = (e: Event) => {
      if (e.isTrusted) vault.current?.renew();
    };
    const leave = (e: PageTransitionEvent) => {
      stop(!e.persisted && saveTab());
      setStopped(true);
      setActive(false);
      setGuestReply("");
      setPending(null);
    };
    window.addEventListener("pagehide", leave);
    window.addEventListener("pointerdown", renew, { passive: true });
    window.addEventListener("keydown", renew);
    window.addEventListener("wheel", renew, { passive: true });
    return () => {
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pointerdown", renew);
      window.removeEventListener("keydown", renew);
      window.removeEventListener("wheel", renew);
      stop();
    };
  }, [stop, setActive]);
  const admitted = Boolean(own && snapshot?.names.has(own.identity));
  useEffect(() => {
    setActive(admitted && !stopped);
  }, [admitted, stopped, setActive]);
  const expiresAt =
    pending?.expiresAt ?? (admitted ? undefined : offer?.expiresAt);
  useEffect(() => {
    if (!expiresAt) return;
    const check = () => setExpired(Date.now() >= expiresAt);
    check();
    const timer = setTimeout(
      check,
      Math.min(Math.max(0, expiresAt - Date.now()), 2_147_483_647),
    );
    return () => clearTimeout(timer);
  }, [expiresAt]);
  const append = (
    sender: string,
    text: string,
    attachment?: GroupChatMessage["attachment"],
    transferId?: string,
  ) => {
    if (transferId && log.hasFile(transferId)) return;
    const id = log.append({
      sender: readableLabel(sender, latest.current),
      mine: sender === session.current?.contact.identity,
      text,
      attachment,
      transferId,
    });
    setMessageCount(id);
    return vault.current
      ?.append(log.window(id - 1, id)[0])
      .catch(() =>
        setNotice(
          "This browser could not save the latest message for refresh.",
        ),
      );
  };
  const completingIntroduction = useRef<AbortController | null>(null);
  const hostListener = useCallback(
    (
      group: Session,
      card: GroupEntry,
      hostSeat: string | undefined,
      token: number,
    ) => {
      introduction.current?.abort();
      const controller = new AbortController();
      introduction.current = controller;
      setStep("");
      void listenForGuest({
        group,
        entry: card,
        host: true,
        hostSeat,
        onAcceptingAnswer: () => {
          if (!reusableGroupEntry(card))
            completingIntroduction.current = controller;
        },
        lookup: networkHelp,
        lookupUrls: sessionLookup.current?.selected
          ? [sessionLookup.current.selected.url]
          : [],
        signal: controller.signal,
        onStep: (message, problem) => {
          if (!controller.signal.aborted) {
            setStep(message);
            setProblem(problem);
          }
        },
      })
        .then(() => {
          if (!controller.signal.aborted) {
            setInvitation(null);
            setStep("");
          }
        })
        .catch((cause) => {
          if (
            !controller.signal.aborted &&
            introduction.current === controller &&
            version.current === token
          ) {
            try {
              group.cancelInvite();
            } catch {
              /* A certified change finishes on the group channel. */
            }
            setInvitation(null);
            setStep("");
            setProblem(
              cause instanceof IntroductionError ? cause.problem : undefined,
            );
            setNotice(
              cause instanceof Error
                ? cause.message
                : "The introduction could not be completed.",
            );
          }
        })
        .finally(() => {
          if (completingIntroduction.current === controller)
            completingIntroduction.current = null;
        });
    },
    [networkHelp],
  );
  const listeningFor = useRef<string | undefined>(undefined);
  const [unusableTicket, setUnusableTicket] = useState<string>();
  const currentTicket = snapshot?.invitation,
    contactReady = snapshot?.invitationReady;
  const isCoordinator = !!own && own.identity === snapshot?.coordinator;
  const admissionQuorum = snapshot?.admissionQuorum;
  const canAnswerReturn =
    recovery &&
    !snapshot?.checkingReturnHead &&
    snapshot?.reusableInvitation &&
    (!handoff || heldVerifiedEdge);
  useEffect(() => {
    const group = session.current,
      ticket = currentTicket;
    if (
      !group ||
      !ticket ||
      !isCoordinator ||
      !(admissionQuorum || canAnswerReturn)
    ) {
      if (listeningFor.current) {
        // Installing the one-use admission consumes the ticket before the
        // coordinator finishes its receipt on the introduction connection.
        if (
          ticket ||
          !isCoordinator ||
          completingIntroduction.current !== introduction.current
        )
          introduction.current?.abort();
        setInvitation(null);
        setStep("");
      }
      listeningFor.current = undefined;
      return;
    }
    const backup = group.activeIntroduction();
    if (!backup || !contactReady) return;
    const service = backup.entry.service;
    const accepted = config.service;
    const allowed =
      discovery === "blind" &&
      !offline &&
      (service?.kind === "custom"
        ? accepted?.kind === "custom" &&
          service.windowMs === accepted.windowMs &&
          service.origins.every((origin, i) => origin === accepted.origins[i])
        : service?.kind === "operators"
          ? accepted?.kind === "operators" &&
            operatorConsent(service.operators) ===
              operatorConsent(accepted.operators)
          : accepted?.kind !== "custom" && accepted?.kind !== "operators");
    const expire = () => {
      if (group.activeIntroduction()?.entry.key !== backup.entry.key) return;
      setUnusableTicket(ticket);
      setInvitation(null);
      setStep("");
    };
    if (!allowed || expiredGroupEntry(backup.entry)) {
      expire();
      return;
    }
    if (listeningFor.current !== ticket) {
      listeningFor.current = ticket;
      if (reusableGroupEntry(backup.entry)) setInvitation(backup.entry);
      hostListener(
        group,
        backup.entry,
        backup.contact.hostSeat,
        version.current,
      );
    }
    if (reusableGroupEntry(backup.entry)) return;
    const timer = setTimeout(
      expire,
      Math.max(1, backup.entry.expires - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [
    currentTicket,
    contactReady,
    isCoordinator,
    admissionQuorum,
    canAnswerReturn,
    config.service,
    discovery,
    offline,
    hostListener,
  ]);
  const prepareInvite = async (group: Session, token: number) => {
    setPending(null);
    setExpired(false);
    setBusy(true);
    setNotice("");
    try {
      if (discovery === "blind") {
        const service = getService.current;
        let card = newGroupEntry(
          group.groupId,
          group.contact.identity,
          recovery,
        );
        if (service?.kind === "custom" || service?.kind === "operators")
          card.service = service;
        if (service?.kind === "reserved") {
          card.service = { kind: "reserved", guest: service.guest };
          // Each checkout covers exactly this pair. Subsequent links use the free service.
          getService.current = undefined;
        }
        const hostSeat =
          service?.kind === "reserved" ? service.host : undefined;
        const origin = group.invitationOrigin();
        if (
          origin &&
          (!card.service ||
            card.service.kind === "operators" ||
            (latest.current?.members.length ?? 0) > 1)
        ) {
          card = await protectGroupEntry(
            card,
            origin.anchor,
            origin.head,
            hostSeat,
            !card.service || card.service.kind === "operators",
          );
          await group.signInvitationLookup(card);
          await group.setIntroduction(introductionContact(card, hostSeat));
        } else {
          await group.signInvitationLookup(card);
          hostListener(group, card, hostSeat, token);
        }
        if (version.current === token) setInvitation(card);
        return;
      }
      const card = await group.createInvite();
      if (version.current === token) {
        setExpired(false);
        setPending(card);
      }
    } catch {
      if (version.current === token)
        setNotice(
          "An invitation could not be created. Check that you are the coordinator and the group can reach its members.",
        );
    } finally {
      if (version.current === token) {
        working.current = false;
        setBusy(false);
      }
    }
  };
  const begin = async (explicitJoin = false) => {
    if (working.current || session.current || stopped) return;
    if (!lookup || lookup.error) return;
    if (
      handoff?.consentGeneration !== undefined &&
      handoff.consentGeneration !== currentInvitationGeneration()
    ) {
      setStartFailure(
        "Room permissions were cleared. Open the invitation to join again.",
      );
      return;
    }
    if (
      entry &&
      (savedInvitation.checking ||
        (!explicitJoin && savedInvitation.readStatus() !== "accepted"))
    )
      return;
    const attempt = beginConnectionTimeline("members");
    if (!offline && requiresDirectConsent() && !allowDirectOnce) {
      setNotice("Allow a direct connection for this group to continue.");
      return;
    }
    if (
      (offer && rollingInviteExpired(offer)) ||
      (entry && expiredGroupEntry(entry))
    ) {
      setExpired(true);
      setStartFailure("This invitation expired. Ask the host for a new one.");
      return;
    }
    if (
      explicitJoin ||
      (!operators && !invited && !offer && !volunteer && startOnOpen)
    )
      acknowledge();
    if (
      needsServerConsent &&
      consent.some((server) => !hasServerConsent(server))
    )
      return;
    let displayName;
    try {
      displayName = rollingDisplayName(name);
    } catch {
      setNotice("Use up to 32 visible characters for your display name.");
      return;
    }
    working.current = true;
    setStarting(true);
    setStartFailure("");
    setProblem(undefined);
    setNotice("");
    const token = ++version.current;
    try {
      const approvalGeneration = await startInvitationGeneration();
      if (version.current !== token) return;
      sessionGeneration.current = approvalGeneration;
      const { createDynamicGroup, newDynamicGroupId } =
        await import("../lib/dynamicGroupTransport");
      if (version.current !== token) return;
      const restored = handoff ? await GroupReload.restore(handoff) : undefined;
      if (version.current !== token) {
        restored?.vault.close();
        return;
      }
      if (restored) {
        vault.current = restored.vault;
        setCanRestore(true);
        const messages = await restored.vault.messages();
        for (const message of messages) log.append(message);
        setMessageCount(messages.length);
      }
      const groupId =
        handoff?.state.groupId ??
        offer?.groupId ??
        entry?.groupId ??
        newDynamicGroupId();
      let verifiedPair: Promise<ServerDescriptor[]> | undefined;
      const checkPair = (
        pair: NonNullable<typeof operators>,
        signal: AbortSignal,
      ) => {
        if (
          !operators ||
          operatorConsent(pair) !== operatorConsent(operators) ||
          !introductionConsent.every(hasServerConsent)
        )
          throw Error(
            "The introduction operators changed. Review the invitation again.",
          );
        if (!verifiedPair) {
          const check = new AbortController();
          operatorCheck.current = check;
          verifiedPair = verifyOperators(
            pair,
            AbortSignal.any([signal, attempt.signal, check.signal]),
          )
            .catch((error) => {
              verifiedPair = undefined;
              throw error;
            })
            .finally(() => {
              if (operatorCheck.current === check) operatorCheck.current = null;
            });
        }
        return verifiedPair;
      };
      const group = await createDynamicGroup({
        groupId,
        founder: !isGuest && !restored,
        recovery,
        recoveryOperators: operators,
        verifyIntroducers: async (pair, signal) => {
          await checkPair(pair, signal);
        },
        restored:
          restored && handoff
            ? { ...restored, state: handoff.state }
            : undefined,
        storage: async (identity, cert) => {
          if (vault.current) return vault.current;
          if (offline) return;
          const store = await GroupReload.create(identity, cert).catch(
            () => undefined,
          );
          if (version.current !== token) {
            store?.close();
            return;
          }
          vault.current = store;
          setCanRestore(!!store);
          return store;
        },
        allowDirect: !restrictDirect,
        useStun: selectedLookup || afterIntroduction ? "auto" : false,
        lookupPolicy: lookup.policy,
        carriedLookupPolicy: lookup.carriedPolicy,
        confirmLookup: async () => {
          if (
            version.current !== token ||
            currentInvitationGeneration() !== approvalGeneration ||
            (needsServerConsent && !consent.every(hasServerConsent)) ||
            (entry &&
              !explicitJoin &&
              savedInvitation.readStatus() !== "accepted")
          )
            throw Error(
              "Your saved permissions changed. Open the invitation again to join.",
            );
          // A volunteer or a member recovery can succeed without an operator.
          // Verify that pair only when an actual hosted introduction starts.
          const checkedOperators =
            operators &&
            !restored &&
            !offer &&
            !volunteer &&
            discovery === "blind"
              ? await checkPair(operators, attempt.signal)
              : [];
          if (
            version.current !== token ||
            currentInvitationGeneration() !== approvalGeneration ||
            (needsServerConsent && !consent.every(hasServerConsent))
          )
            throw Error(
              "Your saved permissions changed. Open the invitation again to join.",
            );
          sessionLookup.current = { policy: lookup.policy, afterIntroduction };
          if (!selectedLookup) return [];
          try {
            // An introducer can advertise a STUN endpoint at a different hostname.
            // Its just-verified role must constrain this very first session too.
            if (
              checkedOperators.length &&
              !selectRoomLookup(
                { mode: "pin", hint: selectedLookup },
                roomLookupHints(checkedOperators),
                operators,
              )
            )
              throw Error("Lookup is operated by a room introducer.");
            await confirmRoomLookup(selectedLookup, attempt.signal);
            if (
              version.current !== token ||
              currentInvitationGeneration() !== approvalGeneration
            )
              throw Error("Your saved permissions changed.");
            sessionLookup.current.selected = selectedLookup;
            return [selectedLookup.url];
          } catch {
            attempt.signal.throwIfAborted();
            if (
              version.current !== token ||
              currentInvitationGeneration() !== approvalGeneration
            )
              throw Error(
                "Your saved permissions changed. Open the invitation again to join.",
              );
            setNotice(
              "The selected lookup service could not be confirmed. Trying without STUN. Some networks may fail to connect.",
            );
            return [];
          }
        },
        ...(afterIntroduction && {
          confirmIntroducedLookup: async (
            stores: readonly string[],
            signal: AbortSignal,
          ) => {
            const permitted = () =>
              version.current === token &&
              currentInvitationGeneration() === approvalGeneration &&
              hasServerConsent(introductionLookupConsent(afterIntroduction));
            if (!permitted()) return [];
            try {
              const urls = await confirmedIntroductionUrls(
                afterIntroduction,
                stores,
                signal,
                await verifiedPair,
              );
              return permitted() ? urls : [];
            } catch {
              signal.throwIfAborted();
              if (permitted())
                setNotice(
                  "The operator’s address lookup could not be verified. Trying without it.",
                );
              return [];
            }
          },
        }),
        ...(displayName ? { name: displayName } : {}),
        onState: (next) => {
          if (version.current !== token) return;
          if (next.connected.length) setHeldVerifiedEdge(true);
          const previous = latest.current;
          if (
            previous?.coordinator &&
            next.coordinator &&
            previous.coordinator !== next.coordinator &&
            previous.names.has(session.current?.contact.identity ?? "")
          )
            setHandoffHost(next.coordinator);
          const sameRoster =
            previous?.epoch === next.epoch &&
            previous.members.length === next.members.length;
          const view = {
            ...next,
            names: sameRoster ? previous.names : rosterNames(next.members),
            directIds: new Set(next.connected),
            relayedIds: new Set(next.relayed),
          };
          latest.current = view;
          setSnapshot(view);
          if (next.phase === "closed") {
            clearHistory();
            setStopped(true);
            setActive(false);
            setPending(null);
            setGuestReply("");
          } else if (
            offer &&
            next.phase === "unavailable" &&
            !view.names.has(session.current?.contact.identity ?? "")
          ) {
            setActive(false);
            setGuestReply("");
          } else if (next.phase === "ready") setGuestReply("");
        },
        onMessage: ({ from, text, id }) => {
          if (version.current === token)
            return append(from, text, undefined, id);
        },
        onFile: (from, progress, transferId) => {
          if (version.current !== token) return;
          const file = progress?.file;
          const saved = file
            ? append(
                from,
                "",
                { file, mimeType: progress.mimeType },
                transferId,
              )
            : undefined;
          setReceiving((previous) => {
            if (!progress || file) {
              if (!(from in previous)) return previous;
              const next = { ...previous };
              delete next[from];
              return next;
            }
            return {
              ...previous,
              [from]:
                "Receiving " +
                displayFileName(progress.filename) +
                " from " +
                readableLabel(from, latest.current) +
                " · " +
                Math.floor((100 * progress.savedSize) / progress.totalSize) +
                "%",
            };
          });
          return saved;
        },
        onError: (message) => {
          if (version.current === token) setNotice(message);
        },
      });
      if (version.current !== token) {
        group.close();
        return;
      }
      session.current = group;
      if (
        currentInvitationGeneration() !== approvalGeneration ||
        ((invited || operators) && !consent.every(hasServerConsent)) ||
        (entry && !explicitJoin && savedInvitation.readStatus() !== "accepted")
      )
        throw Error(
          "Your saved permissions changed. Open the invitation again to join.",
        );
      if (version.current !== token) return;
      setOwn(group.contact);
      if (restored) {
        group.reconnect();
        const resume = new AbortController();
        resumingFile.current = resume;
        void group
          .resumeFile(resume.signal, (n) => {
            if (version.current === token) setResumedBytes(n);
          })
          .then((file) => {
            if (file && version.current === token)
              return append(group.contact.identity, "", {
                file,
                mimeType: file.type,
              });
          })
          .catch((cause) => {
            if (version.current === token)
              setNotice(
                cause instanceof Error
                  ? cause.message
                  : "Could not resume the file.",
              );
          })
          .finally(() => {
            if (version.current === token) {
              setResumedBytes(null);
              resumingFile.current = null;
            }
          });
        if (handoff?.state.chain.certificates.length === 0)
          await prepareInvite(group, token);
      } else if (entry) {
        const controller = new AbortController();
        introduction.current = controller;
        await enterGroup({
          group,
          entry,
          host: false,
          lookup: networkHelp,
          lookupUrls: sessionLookup.current?.selected
            ? [sessionLookup.current.selected.url]
            : [],
          signal: controller.signal,
          onAdmitted: (anchor) => {
            if (
              version.current === token &&
              savedInvitation.digest &&
              consent.every(hasServerConsent)
            )
              rememberJoinedInvitation(
                savedInvitation.digest,
                anchor,
                approvalGeneration,
              );
          },
          onStep: (message, problem) => {
            if (version.current === token) {
              setStep(message);
              setProblem(problem);
            }
          },
        });
      } else if (volunteer && !offer) {
        setStep("Exchanging the invitation through the volunteer…");
        const card = await group.createInvite();
        await volunteer.channel.send(rollingInviteLink(card));
        const answer = readRollingReply(
          await volunteer.channel.receive(),
          card,
        );
        await group.acceptAnswer(answer, answer.member);
      } else if (offer) {
        const answer = await group.answerInvite(offer, offer.coordinator);
        if (version.current === token) {
          const reply = rollingReplyText(answer, offer);
          if (volunteer) {
            setStep("Connecting directly to the group…");
            await volunteer.channel.send(reply);
          } else setGuestReply(reply);
        }
      } else {
        await prepareInvite(group, token);
      }
    } catch (error) {
      if (version.current === token) {
        const failure =
          dailyAllowanceReset(error) === undefined
            ? error
            : new IntroductionError("full", error);
        stop();
        working.current = false;
        setStarting(false);
        setOwn(null);
        setSnapshot(null);
        setCanRestore(false);
        setStep("");
        setActive(false);
        setProblem(
          failure instanceof IntroductionError ? failure.problem : undefined,
        );
        setStartFailure(
          failure instanceof Error
            ? failure.message
            : "The group could not be opened.",
        );
      }
    } finally {
      if (version.current === token) {
        working.current = false;
        setStarting(false);
      }
    }
  };
  const startHost = useEffectEvent(() => {
    void begin();
  });
  useEffect(() => {
    if (
      !autoStart ||
      !lookup ||
      lookup.error ||
      savedInvitation.checking ||
      needsInvitationTap ||
      needsDirectConsent ||
      (needsServerConsent && !acknowledged)
    )
      return;
    let active = true;
    queueMicrotask(() => {
      if (active) startHost();
    });
    return () => {
      active = false;
    };
  }, [
    autoStart,
    lookup,
    needsDirectConsent,
    needsServerConsent,
    acknowledged,
    savedInvitation.checking,
    needsInvitationTap,
  ]);
  const invite = async () => {
    const group = session.current;
    if (!group || working.current || !latest.current?.canInvite) return;
    working.current = true;
    await prepareInvite(group, version.current);
  };
  const admit = async (input: string) => {
    const group = session.current,
      token = version.current;
    if (!group || !pending || working.current) throw Error();
    const answer = readRollingReply(input, pending);
    working.current = true;
    setAdmitting(true);
    setNotice("");
    try {
      await group.acceptAnswer(answer, answer.member);
      if (version.current === token) {
        setPending(null);
        setExpired(false);
      }
    } finally {
      if (version.current === token) {
        working.current = false;
        setAdmitting(false);
      }
    }
  };
  const cancel = async () => {
    const group = session.current,
      token = version.current;
    if (!group || working.current) return;
    working.current = true;
    setBusy(true);
    setNotice("");
    const revokingLink = latest.current?.reusableInvitation;
    try {
      group.cancelInvite();
      if (latest.current?.invitation) await group.setIntroduction(null);
      introduction.current?.abort();
      setInvitation(null);
      setStep("");
      if (revokingLink && version.current === token)
        setNotice(
          "Group link revoked. Everyone already here can keep chatting.",
        );
      if (version.current === token) {
        setPending(null);
        setExpired(false);
      }
    } catch {
      if (version.current === token)
        setNotice(
          "The current membership change is being certified. Wait for it to finish.",
        );
    } finally {
      if (version.current === token) {
        working.current = false;
        setBusy(false);
      }
    }
  };
  const members = snapshot?.members ?? [];
  const coordinator = snapshot?.coordinator;
  const reusableLink = !!invitation && reusableGroupEntry(invitation);
  const openTicket =
    currentTicket && contactReady && currentTicket !== unusableTicket;
  const canSend = admitted && snapshot?.canSend === true;
  const joined = Boolean(
    admitted &&
    snapshot &&
    !["waiting", "joining", "closed"].includes(snapshot.phase),
  );
  const staleInvite = !admitting && (expired || snapshot?.canInvite);
  const needsPermission = needsDirectConsent && !allowDirectOnce;
  const send = async (text: string) => {
    const group = session.current;
    if (!group || !own || !canSend) throw Error();
    await group.send(text, (id) => {
      if (session.current === group)
        void append(own.identity, text, undefined, id);
    });
  };
  const sendFile = async (
    file: File,
    signal: AbortSignal,
    confirmed: (bytes: number) => void,
  ) => {
    const group = session.current;
    if (!group || !canSend) throw Error("The group is reconnecting.");
    await group.sendFile(file, signal, confirmed);
    if (session.current === group)
      append(group.contact.identity, "", { file, mimeType: file.type });
  };
  if (stopped)
    return (
      <section className='vol-card'>
        <h3>This tab left the group</h3>
        <p role='status'>{notice || "You left the group."}</p>
      </section>
    );
  const namedAction =
    (problem === "slow" || problem === "full") && namedRoomAction;
  if (startFailure)
    return (
      <section className='vol-card'>
        <h3>
          {expired
            ? "Invitation expired"
            : isGuest
              ? "Couldn’t join the group"
              : "Couldn’t open the group"}
        </h3>
        <p role='alert'>{startFailure}</p>
        <ConnectionReport />
        {volunteer && (
          <p>
            Keep both tabs open. If these networks can’t connect directly, try
            another network and ask the volunteer for a fresh invitation.
          </p>
        )}
        {namedAction}
        {!namedAction &&
          problem !== "relay-unreachable" &&
          entry &&
          !expired &&
          (reusableGroupEntry(entry) ||
            (problem && !expiredGroupEntry(entry))) && (
            <>
              {reusableGroupEntry(entry) && (
                <p>You can reuse this invitation.</p>
              )}
              <button
                type='button'
                className='ex-button'
                onClick={() => void begin(true)}
              >
                Try again
              </button>
            </>
          )}
      </section>
    );
  const sharing = (
    <>
      {acknowledged && needsInvitationTap && (
        <p>
          {savedInvitation.status === "other invitation"
            ? "This invitation is new to this browser."
            : savedInvitation.status === "no history"
              ? "This browser hasn’t saved this invitation."
              : "You have not joined this room before."}{" "}
          Joining shows your network address to its members.
        </p>
      )}
      <PrivateGroupSharing
        config={config}
        selectedLookup={selectedLookup}
        afterIntroduction={afterIntroduction}
        restrictDirect={restrictDirect}
        volunteer={!!volunteer}
        offline={offline}
        paid={
          config.service?.kind === "reserved" ||
          entry?.service?.kind === "reserved"
        }
        namedRoom={namedRoom}
        id={choiceId}
      />
    </>
  );
  if (!own && !starting && savedInvitation.checking)
    return <p role='status'>Checking this invitation…</p>;
  if (!own && !starting && lookup?.error)
    return <p role='alert'>{lookup.error}</p>;
  if (
    !own &&
    !starting &&
    (invited || (volunteer && selectedLookup)) &&
    (!acknowledged || needsInvitationTap) &&
    !needsDirectConsent &&
    !confirmHostChange
  )
    return (
      <section className='vol-card group-setup'>
        <div className='group-setup-scroll'>{sharing}</div>
        <footer className='group-setup-footer'>
          <RoomAgreement action='Join' offline={offline} />
          <button
            type='button'
            className='ex-button'
            aria-describedby={choiceId + "-data"}
            disabled={!lookup}
            onClick={() => void begin(true)}
          >
            Join
          </button>
        </footer>
      </section>
    );
  if (
    !own &&
    !starting &&
    (!autoStart ||
      needsPermission ||
      needsInvitationTap ||
      (needsServerConsent && !acknowledged))
  )
    return (
      <section className='vol-card group-setup'>
        <div className='group-setup-scroll'>
          {(offer || confirmHostChange) && (
            <div className='group-setup-intro'>
              {offer && (
                <p>
                  <strong>{label(offer.coordinator)}</strong> invited you. Join,
                  then send them the reply before {clockTime(offer.expiresAt)}.
                </p>
              )}
              {confirmHostChange && (
                <p className='vol-note'>
                  This link connects you to the current host, who can see your
                  IP address. Other peers you connect to directly can see it
                  too.
                </p>
              )}
            </div>
          )}
          <div className='group-setup-content'>
            {!isGuest && !offline && (
              <fieldset className='group-invite-method'>
                <legend>How people join</legend>
                <div className='room-invite-method'>
                  {(["blind", "exchange"] as const).map((method) => (
                    <label key={method}>
                      <input
                        type='radio'
                        name={choiceId + "-method"}
                        value={method}
                        checked={discovery === method}
                        onChange={() =>
                          setConfig({
                            ...config,
                            discovery: method,
                            recovery:
                              method === "blind" &&
                              config.service?.kind !== "custom"
                                ? "blind"
                                : "peers",
                          })
                        }
                      />
                      <span>
                        <strong>
                          {method === "blind"
                            ? "Open an invite link"
                            : "Exchange an invitation and reply"}
                        </strong>
                        <small>
                          {method === "blind"
                            ? "Two servers introduce your browsers automatically."
                            : "Send an invitation, then paste the reply your guest sends back."}
                        </small>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            {sharing}
            <div className='group-setup-fields'>
              {offer && expired ? (
                <p role='status'>
                  This invitation has expired. Ask your inviter for a fresh one.
                </p>
              ) : (
                <>
                  <label className='vol-field group-name'>
                    <span>
                      Your display name <small>(optional)</small>
                    </span>
                    <input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      maxLength={64}
                      autoComplete='off'
                      placeholder='Name shown to the group'
                    />
                  </label>
                  {!offline && !isGuest && discovery === "blind" && (
                    <div className='group-introduction'>
                      <IntroductionOperatorSettings
                        onChange={chooseService}
                        onLookup={setInspected}
                      />
                      <p>
                        {config.service?.kind === "custom" ? (
                          <>
                            Your introduction servers are{" "}
                            <bdi>
                              {new URL(config.service.origins[0]).hostname}
                            </bdi>{" "}
                            and{" "}
                            <bdi>
                              {new URL(config.service.origins[1]).hostname}
                            </bdi>
                            .
                          </>
                        ) : config.service?.kind === "operators" ? (
                          "Each selected operator supplies one store for this invitation."
                        ) : config.service?.kind === "reserved" ? (
                          "Your first invitation uses the introduction you reserved."
                        ) : (
                          "Free introduction. No wallet or payment required."
                        )}
                      </p>
                      {config.service?.kind !== "operators" && (
                        <Suspense fallback={null}>
                          <IntroductionOptions
                            key={config.service?.kind ?? "sponsored"}
                            group
                            onPrepared={chooseService}
                            onStatus={setNotice}
                          />
                        </Suspense>
                      )}
                    </div>
                  )}
                  <fieldset className='group-connection-options'>
                    <legend>Connection settings</legend>
                    {!offline && (
                      <label className='group-option'>
                        <input
                          type='checkbox'
                          checked={recovery}
                          onChange={(e) =>
                            setConfig({
                              ...config,
                              recovery: e.target.checked ? "blind" : "peers",
                            })
                          }
                        />
                        <span>
                          <strong>Reconnect automatically</strong>
                          <small>
                            If every peer disconnects from you, try the{" "}
                            {operators
                              ? "selected operators"
                              : "introduction servers"}{" "}
                            to find the group again.
                          </small>
                        </span>
                      </label>
                    )}
                    {offer && (
                      <label className='group-option'>
                        <input
                          type='checkbox'
                          checked={inviterOnly}
                          onChange={(e) =>
                            setConfig({
                              ...config,
                              inviterOnly: e.target.checked,
                            })
                          }
                        />
                        <span>
                          <strong>
                            Share my network address only with the person who
                            invited me
                          </strong>
                          <small>
                            If your inviter leaves, you may need a fresh
                            invitation.
                          </small>
                        </span>
                      </label>
                    )}
                    {!isGuest &&
                      !offline &&
                      networkHelp &&
                      (lookup?.eligible.length ?? 0) > 0 && (
                        <label>
                          Lookup for this room
                          <select
                            value={
                              hostLookup.mode === "pin"
                                ? JSON.stringify(lookupFields(hostLookup.hint))
                                : "auto"
                            }
                            onChange={(e) =>
                              setHostLookup(
                                e.target.value === "auto"
                                  ? automaticLookup
                                  : {
                                      mode: "pin",
                                      hint: readLookupHint(
                                        JSON.parse(e.target.value),
                                      ),
                                    },
                              )
                            }
                          >
                            <option value='auto'>
                              Each visitor chooses an eligible operator
                            </option>
                            {(lookup?.eligible ?? []).map((h) => (
                              <option
                                key={JSON.stringify(lookupFields(h))}
                                value={JSON.stringify(lookupFields(h))}
                              >
                                {h.name} · {h.url}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                    <label className='group-option'>
                      <input
                        type='checkbox'
                        checked={networkHelp}
                        disabled={signedLookup?.policy.mode === "never"}
                        onChange={(e) =>
                          setConfig({ ...config, lookup: e.target.checked })
                        }
                      />
                      <span>
                        <strong>Allow an internet address lookup</strong>
                        <small>
                          Peers can use it across networks. It can also receive
                          a request on the same Wi-Fi.
                        </small>
                      </span>
                    </label>
                  </fieldset>
                  {needsDirectConsent && (
                    <>
                      <p className='vol-note'>
                        This device previously required a server relay.
                        Connecting directly shares your network address with the
                        peers you connect to.
                      </p>
                      <label className='vol-check'>
                        <input
                          type='checkbox'
                          checked={allowDirectOnce}
                          onChange={(e) => setAllowDirectOnce(e.target.checked)}
                        />
                        Allow direct connections for this group only
                      </label>
                    </>
                  )}
                </>
              )}
              {notice && (
                <p className='vol-error' role='alert'>
                  {notice}
                </p>
              )}
            </div>
          </div>
        </div>
        {!(offer && expired) && (
          <footer className='group-setup-footer'>
            {isGuest && (
              <RoomAgreement
                action={invited && servers.length ? "Join" : "Join group"}
                offline={offline}
              />
            )}
            <button
              type='button'
              className='vol-secondary group-sharing-jump'
              onClick={() => document.getElementById(choiceId)?.focus()}
            >
              Who sees my data?
            </button>{" "}
            <button
              className='ex-button'
              type='button'
              disabled={needsPermission || !lookup}
              aria-describedby={choiceId + "-data"}
              onClick={() => void begin(true)}
            >
              {invited && servers.length
                ? "Join"
                : isGuest
                  ? "Join group"
                  : "Start group"}
            </button>
          </footer>
        )}
      </section>
    );
  if (!joined && offer && (expired || snapshot?.phase === "unavailable"))
    return (
      <section className='vol-card'>
        <h3>{expired ? "Invitation expired" : "Admission interrupted"}</h3>
        <ConnectionReport />
        <p role='status'>
          {expired
            ? "Ask the person who invited you for a fresh invitation and open it to join."
            : "The connection closed before the group confirmed your membership. Ask the person who invited you for a fresh invitation."}
        </p>
      </section>
    );
  if (
    !own ||
    !joined ||
    (starting && (volunteer || (entry && reusableGroupEntry(entry))))
  )
    return (
      <section className='vol-card group-session'>
        <h3>
          {guestReply
            ? "Send your reply"
            : isGuest
              ? "Joining the group"
              : "Starting your group"}
        </h3>
        {guestReply ? (
          <>
            <p>
              Copy the reply and send it back to{" "}
              <strong>
                {offer
                  ? label(offer.coordinator)
                  : "the person who invited you"}
              </strong>
              . Keep this tab open. Your chat will appear when they admit you.
            </p>
            <CopyPrivateCode value={guestReply} label='Copy reply' />
          </>
        ) : (
          <p role='status'>
            {step ||
              (starting
                ? "Preparing your group connection…"
                : "Waiting for the group to confirm you’ve joined…")}
          </p>
        )}
        {notice && (
          <p role='status' className='vol-feedback'>
            {notice}
          </p>
        )}
        {namedAction}
        {sharing}
        <ConnectionReport />
      </section>
    );
  return (
    <section className='vol-card group-session group-session-live'>
      <div className='group-room-controls'>
        <div className='group-room-bar'>
          <details className='group-room-disclosure' name={choiceId + "-panel"}>
            <summary>
              <h3>
                {members.length}{" "}
                <span className='group-room-context'>group </span>
                {members.length === 1 ? "member" : "members"}
              </h3>
            </summary>
            <div className='group-room-popover'>
              <GroupRoster state={snapshot!} ownId={own.identity} />
              {members.length === 1 && coordinator === own.identity && (
                <p className='vol-note'>
                  Keep this tab open until someone joins.
                </p>
              )}
            </div>
          </details>
          <details className='group-room-disclosure' name={choiceId + "-panel"}>
            <summary>
              <span className='group-room-context'>Room </span>details
            </summary>
            <div className='group-room-popover'>
              {sharing}
              <GroupConnections
                state={snapshot!}
                ownId={own.identity}
                web={!offline}
              />
              <ConnectionReport />
              {invitation?.authority && members.length > 1 && (
                <p className='vol-note'>
                  {snapshot?.standbyReady
                    ? "A backup is ready to accept this link if the host leaves."
                    : "This host can accept guests while the group connects a backup."}
                </p>
              )}
              {invitation && step && <p role='status'>{step}</p>}
              <p className='vol-note'>
                {canRestore
                  ? "Refreshing restores this tab’s history for up to 15 minutes. Leaving clears it."
                  : "Leaving or refreshing clears this tab’s group history."}
              </p>
            </div>
          </details>
        </div>
        <div className='group-room-activity'>
          <p className='vol-note' role='status' aria-label='Group coordinator'>
            {snapshot!.phase === "electing" || !coordinator ? (
              "Choosing the next host automatically…"
            ) : (
              <>
                {handoffHost === coordinator
                  ? "Hosting transferred automatically to "
                  : "Invitations managed by "}
                <strong>{readableLabel(coordinator, snapshot)}</strong>
              </>
            )}
          </p>
          {resumedBytes !== null && (
            <p role='status'>
              Resuming your attachment · {resumedBytes.toLocaleString()} bytes
              confirmed.{" "}
              <button
                type='button'
                className='vol-secondary'
                onClick={() => resumingFile.current?.abort()}
              >
                Cancel transfer
              </button>
            </p>
          )}

          {snapshot!.phase === "unavailable" && !snapshot!.reachable.length && (
            <>
              <p role='status'>
                {!snapshot!.standbyReady
                  ? snapshot!.reusableInvitation
                    ? "You’ve lost your connection to the group. Keep this tab open to reconnect, or open the same group link when a host is online."
                    : "You’ve lost your only connection to the group. If no one reconnects, ask another member for a fresh invitation."
                  : "Waiting to reconnect with the group. Your browser will try again automatically."}
              </p>
              <button
                type='button'
                className='vol-secondary'
                onClick={() => session.current?.retryLinks()}
              >
                Retry connections
              </button>
            </>
          )}
          {openTicket &&
            coordinator === own.identity &&
            !invitation &&
            !busy && (
              <div className='vol-step'>
                <p role='status'>
                  An invitation is already open. Its guest can join using the
                  link they received.
                </p>
                <button
                  type='button'
                  className='vol-secondary'
                  onClick={() => void cancel()}
                >
                  Cancel invitation
                </button>
              </div>
            )}
          {!pending && busy && <p role='status'>Preparing invitation…</p>}
          {!pending &&
            !invitation &&
            !openTicket &&
            !busy &&
            snapshot!.canInvite &&
            coordinator === own.identity && (
              <button
                className='ex-button'
                type='button'
                disabled={busy}
                onClick={() => void invite()}
              >
                {discovery === "blind" && !config.service
                  ? "Create new group link"
                  : "Invite someone"}
              </button>
            )}
          {invitation && (
            <section
              className='vol-step group-invitation'
              aria-label='Group link'
            >
              {reusableLink ? (
                <p>Anyone with this link can join until you revoke it.</p>
              ) : (
                <p>
                  Share this link privately. The first person to open it can
                  join. It expires at {clockTime(invitation.expires)}.
                </p>
              )}

              <CopyPrivateCode
                key={invitation.key}
                qrLabel={
                  reusableLink ? "QR code for the group invitation" : undefined
                }
                value={groupEntryLink(invitation)}
                label='Copy invitation'
              >
                <button
                  type='button'
                  className='vol-secondary'
                  disabled={busy}
                  onClick={() => void cancel()}
                >
                  {reusableLink ? "Revoke group link" : "Cancel invitation"}
                </button>
              </CopyPrivateCode>
            </section>
          )}
          {namedAction}
          {pending && (
            <section className='vol-step'>
              <h3>{staleInvite ? "Invitation closed" : "Invite one person"}</h3>
              {staleInvite ? (
                <p role='status'>
                  {expired
                    ? "This invitation expired before your guest was admitted."
                    : "The group changed or the connection closed before your guest was admitted."}
                </p>
              ) : (
                <>
                  <p>
                    Send the link privately to your guest. When they send back
                    their reply, paste it below and choose Admit guest. The link
                    expires at {clockTime(pending.expiresAt)}.
                  </p>
                  <CopyPrivateCode
                    value={rollingInviteLink(pending)}
                    label='Copy invitation'
                  />
                  <PastePrivateCode
                    label='Guest reply'
                    action='Admit guest'
                    problem='Use the complete reply from the guest you invited. If the group changed or the invitation expired, create a fresh invitation.'
                    accept={admit}
                  />
                </>
              )}
              {admitting ? (
                <p role='status'>
                  The group is confirming your guest’s membership…
                </p>
              ) : staleInvite && snapshot!.canInvite ? (
                <button
                  className='ex-button'
                  type='button'
                  disabled={busy}
                  onClick={() => void invite()}
                >
                  Create fresh invitation
                </button>
              ) : (
                <button
                  className='vol-secondary'
                  type='button'
                  disabled={busy}
                  onClick={() => void cancel()}
                >
                  {expired ? "Dismiss expired invitation" : "Cancel invitation"}
                </button>
              )}
            </section>
          )}
          {notice && (
            <p role='status' className='vol-feedback'>
              {notice}
            </p>
          )}
        </div>
      </div>
      <PrivateGroupMessages
        messages={visibleMessages}
        history={
          messageCount > GROUP_HISTORY_LIMIT
            ? {
                start,
                end,
                total: messageCount,
                earlier:
                  start > 0
                    ? () =>
                        setOlderStart(Math.max(0, start - GROUP_HISTORY_LIMIT))
                    : undefined,
                newer:
                  start + GROUP_HISTORY_LIMIT < newestStart
                    ? () => setOlderStart(start + GROUP_HISTORY_LIMIT)
                    : undefined,
                latest:
                  olderStart !== null ? () => setOlderStart(null) : undefined,
              }
            : undefined
        }
        send={send}
        delivery={
          new Map(
            snapshot?.pendingTexts.map(({ id, waiting }) => [
              id,
              waiting.map((member) => readableLabel(member, snapshot)),
            ]),
          )
        }
        sendFile={sendFile}
        receiving={Object.values(receiving)}
        fileWaiting={snapshot?.fileWaiting.map((member) =>
          readableLabel(member, snapshot),
        )}
        maxBytes={ROLLING_TEXT_BYTES}
        canSend={canSend}
        allowDraftWhileWaiting
      />
    </section>
  );
}
