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
} from "react";
import {
  onRoomConnection,
  roomConfiguration,
  requiresDirectConsent,
  inviterOnlyPreference,
  type BlindService,
} from "../lib/roomConnection";
import { displayFileName } from "../lib/roomAttachment";
import {
  groupEntryLink,
  enterGroup,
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
  rollingReplyText,
} from "../lib/rollingGroupInvite";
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
  handoffHost,
}: {
  state: ChatState;
  ownId: string;
  handoffHost: string | null;
}) {
  const { members, coordinator } = state;
  return (
    <>
      <p className='vol-note' role='status' aria-label='Group coordinator'>
        {state.phase === "electing" ? (
          "Choosing the next host automatically…"
        ) : coordinator ? (
          <>
            {handoffHost === coordinator
              ? "Hosting transferred automatically to "
              : "Invitations managed by "}
            <strong>{readableLabel(coordinator, state)}</strong>
          </>
        ) : (
          "Choosing who manages invitations next…"
        )}
      </p>
      <ul
        aria-label='Group members'
        data-membership-epoch={state.epoch}
        className='flex flex-wrap gap-x-4 gap-y-1'
      >
        {members.map((member) => (
          <li key={member.identity}>
            {readableLabel(member.identity, state)}
            {member.identity === ownId ? " · You" : ""}
          </li>
        ))}
      </ul>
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
            This browser is prepared for the person managing invitations to
            leave.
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
      </details>
    </>
  );
});

export default function RollingPrivateGroup({
  offer,
  entry,
  handoff,
  namedRoom = false,
  offline = false,
  startOnOpen = false,
  setActive,
  leaveAction,
}: {
  offer?: DynamicGroupInvite;
  entry?: GroupEntry;
  handoff?: GroupHandoff;
  namedRoom?: boolean;
  offline?: boolean;
  startOnOpen?: boolean;
  setActive: (active: boolean) => void;
  leaveAction: PrivateGroupLeaveRef;
}) {
  const [name, setName] = useState("");
  const [config, setConfig] = useState(() => {
    const discovery =
      handoff?.discovery ?? (offline || offer ? "exchange" : "blind");
    const savedRecovery = handoff?.recovery ?? entry?.recovery;
    return roomConfiguration(discovery, {
      ...(savedRecovery === undefined
        ? {}
        : { recovery: savedRecovery ? "blind" : "peers" }),
      lookup: handoff?.lookup ?? !offline,
      inviterOnly: handoff?.inviterOnly ?? inviterOnlyPreference(),
      service:
        handoff?.custom ??
        (entry?.service?.kind === "custom" ? entry.service : undefined),
    });
  });
  const { discovery, lookup: networkHelp, inviterOnly } = config;
  const recovery = config.recovery === "blind";
  const getService = useRef(config.service);
  const [selectService, setSelectService] = useState(
    () =>
      typeof location !== "undefined" &&
      location.hash.startsWith("#group-booking="),
  );
  const chooseService = useCallback((service: BlindService) => {
    getService.current = service;
    setConfig((previous) => ({
      ...previous,
      service,
      recovery: service.kind === "custom" ? "peers" : previous.recovery,
    }));
    setSelectService(false);
  }, []);
  const vault = useRef<GroupReload | undefined>(undefined);
  const [canRestore, setCanRestore] = useState(false);
  const resumingFile = useRef<AbortController | null>(null);
  const [resumedBytes, setResumedBytes] = useState<number | null>(null);
  const [invitation, setInvitation] = useState<GroupEntry | null>(null);
  const [step, setStep] = useState("");
  const introduction = useRef<AbortController | null>(null);
  const isGuest = !!(offer || entry);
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
      introduction.current?.abort();
      const handle = session.current;
      session.current = null;
      handle?.close();
      resumingFile.current?.abort();
      vault.current?.close(keep);
      vault.current = undefined;
      latest.current = null;
      clearHistory();
    },
    [clearHistory],
  );
  const saveTab = useEffectEvent(() => {
    const state = session.current?.checkpoint();
    return !!(
      state &&
      vault.current?.handoff({
        state,
        discovery,
        recovery,
        lookup: networkHelp,
        inviterOnly,
        namedRoom,
        custom: config.service?.kind === "custom" ? config.service : undefined,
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

        signal: controller.signal,
        onStep: (message) => {
          if (!controller.signal.aborted) setStep(message);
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
            setNotice(
              cause instanceof Error
                ? cause.message
                : "The introduction could not be completed.",
            );
          }
        });
    },
    [],
  );
  const listeningFor = useRef<string | undefined>(undefined);
  const [unusableTicket, setUnusableTicket] = useState<string>();
  const currentTicket = snapshot?.invitation,
    contactReady = snapshot?.invitationReady;
  const isCoordinator = !!own && own.identity === snapshot?.coordinator;
  const admissionQuorum = snapshot?.admissionQuorum;
  useEffect(() => {
    const group = session.current,
      ticket = currentTicket;
    if (!group || !ticket || !isCoordinator || !admissionQuorum) {
      if (listeningFor.current) {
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
        : accepted?.kind !== "custom");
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
        if (service?.kind === "custom") card.service = service;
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
          (!card.service || (latest.current?.members.length ?? 0) > 1)
        ) {
          card = await protectGroupEntry(
            card,
            origin.anchor,
            origin.head,
            hostSeat,
            !card.service,
          );
          await group.setIntroduction(introductionContact(card, hostSeat));
        } else {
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
  const begin = async () => {
    if (working.current || session.current || stopped) return;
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
    setNotice("");
    const token = ++version.current;
    try {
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
        const messages = await restored.vault.list<GroupChatMessage>("chat");
        for (const message of messages) log.append(message);
        setMessageCount(messages.length);
      }
      const groupId =
        handoff?.state.groupId ??
        offer?.groupId ??
        entry?.groupId ??
        newDynamicGroupId();
      const group = await createDynamicGroup({
        groupId,
        founder: !isGuest && !restored,
        recovery,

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
        allowDirect: (!isGuest && !handoff) || !inviterOnly,
        useStun: networkHelp ? "auto" : false,
        ...(displayName ? { name: displayName } : {}),
        onState: (next) => {
          if (version.current !== token) return;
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
        onMessage: ({ from, text }) => {
          if (version.current === token) append(from, text);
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

          signal: controller.signal,
          onStep: (message) => {
            if (version.current === token) setStep(message);
          },
        });
      } else if (offer) {
        const answer = await group.answerInvite(offer, offer.coordinator);
        if (version.current === token)
          setGuestReply(rollingReplyText(answer, offer));
      } else {
        await prepareInvite(group, token);
      }
    } catch (error) {
      if (version.current === token) {
        stop();
        working.current = false;
        setStarting(false);
        setOwn(null);
        setSnapshot(null);
        setCanRestore(false);
        setStep("");
        setActive(false);
        setStartFailure(
          error instanceof Error
            ? error.message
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
    if (!autoStart || needsDirectConsent) return;
    let active = true;
    queueMicrotask(() => {
      if (active) startHost();
    });
    return () => {
      active = false;
    };
  }, [autoStart, needsDirectConsent]);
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
  const compactLink = reusableLink && members.length > 1;
  const InvitationPanel = compactLink ? "details" : "section";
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
    await group.send(text);
    if (session.current === group) append(own.identity, text);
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
        <p role='status'>{notice || "You have left this private group."}</p>
      </section>
    );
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
        {entry && reusableGroupEntry(entry) && !expired && (
          <>
            <p>
              Keep this tab and a group host’s tab open. You can try the same
              invitation again.
            </p>
            <button
              type='button'
              className='ex-button'
              onClick={() => void begin()}
            >
              Try again
            </button>
          </>
        )}
      </section>
    );
  if (!own && !starting && (!autoStart || needsPermission))
    return (
      <section className='vol-card'>
        <h3>{isGuest ? "Join a private group" : "Start a private group"}</h3>
        {offer ? (
          <p>
            <strong>{label(offer.coordinator)}</strong> invited you to chat.
            Choose Join group, then send your reply back in the conversation
            where you got this link. The invitation expires at{" "}
            {clockTime(offer.expiresAt)}.
          </p>
        ) : entry ? (
          <p>Join the private group using the invitation you received.</p>
        ) : (
          <p>Share a link with the people you want in the group.</p>
        )}
        {namedRoom && (
          <p className='vol-note'>
            You keep your named-room connection. Joining the private group
            creates no signaling registration for your guests.
          </p>
        )}
        {offer && expired ? (
          <p role='status'>
            This invitation has expired. Ask the person who invited you for a
            fresh one.
          </p>
        ) : (
          <>
            <label className='vol-field'>
              Your display name
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={64}
                autoComplete='off'
                placeholder='Optional'
                className='border border-current px-2 py-1 font-normal'
              />
            </label>
            <p id={choiceId} className='vol-note'>
              {confirmHostChange
                ? "You usually connect only to your inviter. Joining with this link lets the group's elected host see your network address."
                : offer && inviterOnly
                  ? "Only the person who invited you can see your network address within this group."
                  : "The people your browser connects to can see your network address."}{" "}
              {networkHelp
                ? "If needed, p2party helps your browser find its internet address."
                : "Your browser will use the addresses it can find on this device."}
            </p>
            {entry?.service?.kind === "custom" && (
              <p>
                Your inviter chose{" "}
                <bdi>{new URL(entry.service.origins[0]).hostname}</bdi> and{" "}
                <bdi>{new URL(entry.service.origins[1]).hostname}</bdi> to
                introduce you. Joining lets these servers see your address and
                connection time.
              </p>
            )}
            <details className='vol-options'>
              <summary>Privacy settings</summary>
              {!isGuest && !offline && (
                <>
                  <label className='vol-check'>
                    <input
                      type='checkbox'
                      checked={discovery === "blind"}
                      onChange={(e) =>
                        setConfig({
                          ...config,
                          discovery: e.target.checked ? "blind" : "exchange",
                          recovery:
                            e.target.checked &&
                            config.service?.kind !== "custom"
                              ? "blind"
                              : "peers",
                        })
                      }
                    />
                    Use blind rendezvous to join from a link
                  </label>
                  <p className='vol-note'>
                    Two stores exchange encrypted introductions. For a private
                    exchange without stores, you and your guest pass a reply
                    yourselves.
                  </p>
                </>
              )}
              {!offline && (
                <label className='vol-check'>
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
                  Reconnect automatically through p2party’s blind stores after
                  losing the last peer connection
                </label>
              )}
              {offer && (
                <label className='vol-check'>
                  <input
                    type='checkbox'
                    checked={inviterOnly}
                    onChange={(e) =>
                      setConfig({ ...config, inviterOnly: e.target.checked })
                    }
                  />
                  Share my network address only with the person who invited me
                </label>
              )}
              {offer && inviterOnly && (
                <p className='vol-note'>
                  If you lose that connection, you may need a fresh invitation.
                </p>
              )}
              {discovery === "exchange" && (
                <label className='vol-check'>
                  <input
                    type='checkbox'
                    checked={networkHelp}
                    onChange={(e) =>
                      setConfig({ ...config, lookup: e.target.checked })
                    }
                  />
                  Allow an internet address lookup if needed
                </label>
              )}
              <p className='vol-note'>
                The address service sees your internet address and the time of
                the request. The lookup carries no invitation or member list.
              </p>
            </details>
            {!offline && !isGuest && discovery === "blind" && (
              <details
                className='vol-options'
                open={selectService}
                onToggle={(e) => {
                  if (e.target === e.currentTarget)
                    setSelectService(e.currentTarget.open);
                }}
              >
                <summary>Introduction service</summary>
                <p className='vol-note'>
                  {config.service?.kind === "custom"
                    ? "Invitations use your two selected stores."
                    : config.service?.kind === "reserved"
                      ? "Your first invitation uses the reserved introduction."
                      : "p2party sponsors each introduction. You can also use your own servers or pay once with test P2PARTY."}
                </p>
                {selectService && (
                  <Suspense fallback={null}>
                    <IntroductionOptions
                      group
                      onPrepared={chooseService}
                      onStatus={setNotice}
                    />
                  </Suspense>
                )}
              </details>
            )}
            {needsDirectConsent && (
              <>
                <p className='vol-note'>
                  This device previously required a server relay. Connecting
                  directly shares your network address with the peers you
                  connect to.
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
            <button
              className='ex-button'
              type='button'
              disabled={needsPermission}
              aria-describedby={choiceId}
              onClick={() => void begin()}
            >
              {isGuest ? "Join group" : "Start group"}
            </button>
          </>
        )}
        {notice && (
          <p className='vol-error' role='alert'>
            {notice}
          </p>
        )}
      </section>
    );
  if (!joined && offer && (expired || snapshot?.phase === "unavailable"))
    return (
      <section className='vol-card'>
        <h3>{expired ? "Invitation expired" : "Admission interrupted"}</h3>
        <p role='status'>
          {expired
            ? "Ask the person who invited you for a fresh invitation and open it to join."
            : "The connection closed before the group confirmed your membership. Ask the person who invited you for a fresh invitation."}
        </p>
      </section>
    );
  if (!own || !joined || (starting && entry && reusableGroupEntry(entry)))
    return (
      <section className='vol-card'>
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
      </section>
    );
  return (
    <section className='vol-card'>
      <h3>
        {members.length === 1
          ? "Your group is ready"
          : members.length + " group members"}
      </h3>
      <GroupRoster
        handoffHost={handoffHost}
        state={snapshot!}
        ownId={own.identity}
      />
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

      {snapshot!.phase === "unavailable" && (
        <>
          <p role='status'>
            {!snapshot!.reachable.length && !snapshot!.standbyReady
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
      {openTicket && coordinator === own.identity && !invitation && !busy && (
        <div className='vol-step'>
          <p role='status'>
            An invitation is already open. Its guest can join using the link
            they received.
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
        <InvitationPanel className={compactLink ? "vol-options" : "vol-step"}>
          {compactLink ? (
            <summary>Group link</summary>
          ) : (
            <h3>{reusableLink ? "Group invitation" : "Invite one person"}</h3>
          )}
          {reusableLink ? (
            <p>
              Share this link with everyone you want in the group. Anyone with
              it can join until you revoke it.
            </p>
          ) : (
            <p>
              Share this link privately. The first person to open it can join.
              It expires at {clockTime(invitation.expires)}.
            </p>
          )}
          {invitation.authority ? (
            <p className='vol-note'>
              {snapshot?.standbyReady
                ? "A backup is ready to accept this link if the host leaves."
                : members.length === 1
                  ? "Keep this tab open until another member joins."
                  : "This host can accept the link now. The group is waiting for a backup connection."}
            </p>
          ) : (
            <p className='vol-note'>
              Keep this tab open until your guest joins.
            </p>
          )}
          <CopyPrivateCode
            value={groupEntryLink(invitation)}
            label='Copy invitation'
          />
          {step && <p role='status'>{step}</p>}
          <button
            type='button'
            className='vol-secondary'
            disabled={busy}
            onClick={() => void cancel()}
          >
            {reusableLink ? "Revoke group link" : "Cancel invitation"}
          </button>
        </InvitationPanel>
      )}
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
                Send the link privately to your guest. When they send back their
                reply, paste it below and choose Admit guest. The link expires
                at {clockTime(pending.expiresAt)}.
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
      {(members.length > 1 || messageCount > 0) && (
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
                          setOlderStart(
                            Math.max(0, start - GROUP_HISTORY_LIMIT),
                          )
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
          sendFile={sendFile}
          receiving={Object.values(receiving)}
          maxBytes={ROLLING_TEXT_BYTES}
          canSend={canSend}
        />
      )}
      {notice && (
        <p role='status' className='vol-feedback'>
          {notice}
        </p>
      )}
      <p className='vol-note'>
        Leaving clears this browser’s group history.{" "}
        {!canRestore
          ? "Keep this tab open while you chat."
          : recovery
            ? "This tab can return after a refresh for 15 minutes. The blind stores help if every peer link closes."
            : "This tab keeps your history through a refresh for 15 minutes. Automatic introductions after a disconnect are off."}
      </p>
    </section>
  );
}
