import {
  beginConnectionTimeline,
  openConnectionInvitation,
  operatorConsent,
  savedOperators,
  type ConnectionProblem,
  groupEntryLink,
  groupLookupBinding,
  enterGroup,
  enterThroughDoor,
  joinByLink,
  memorySeat,
  type DynamicGroupDoorOptions,
  type JoinSeat,
  privateGroupServers,
  expiredGroupEntry,
  reusableGroupEntry,
  listenForGuest,
  newGroupEntry,
  protectGroupEntry,
  introductionContact,
  type GroupEntry,
  GroupReload,
  ROLLING_VERSION,
  PrivateGroupChatHistory,
  type GroupChatMessage,
  ROLLING_TEXT_BYTES,
  rollingDisplayName,
  readRollingReply,
  rollingInviteExpired,
  rollingInviteLink,
  rollingLookupBinding,
  rollingReplyText,
  introductionLookupConsent,
  automaticLookup,
  confirmRoomLookup,
  confirmedIntroductionUrls,
  consentedLookupUrls,
  roomLookupHints,
  selectRoomLookup,
  lookupConsent,
  type RoomLookupSession,
  verifyRoomLookup,
  type DynamicGroupContact,
  type DynamicGroupInvite,
  type DynamicGroupState,
  createDynamicGroup,
  newDynamicGroupId,
  type BlindService,
} from "@p2party/rooms";
import { hostedTextOptions } from "../lib/hostedText";
import {
  prepareRememberRoom,
  rememberRoomsEnabled,
  onRememberRooms,
} from "../lib/rememberRoom";
import { alertRoomText, roomAlertMode } from "../lib/roomAlerts";
import { markRoomRead, restoreRoomUnread, roomUnread } from "../lib/roomUnread";
import { roomLink, siteRoomFragment } from "../lib/roomRoutes";
import { connectionProblemWords } from "../lib/roomWords";
import {
  type GroupHandoff,
  type SeatHandoff,
  freshRoomReload,
  roomReloadDeadline,
} from "../lib/groupHandoff";
import {
  reloadLifetime,
  dropGroupHandoff,
  saveGroupHandoff,
} from "../lib/groupHandoff";
import { reportWords } from "../lib/roomWords";
import { verifyOperators } from "../lib/verifyIntroductionOperators";
import { serverInstances } from "../lib/serverDirectory";
import { stepWords, wordsNoticeWords, type EntryWay } from "../lib/roomSteps";
import { useInvitationConsent, useServerNotices } from "./useServerNotice";
import {
  hasServerConsent,
  currentInvitationGeneration,
  startInvitationGeneration,
  rememberJoinedInvitation,
} from "../lib/serverNotice";
import { RoomRefusal } from "../lib/inviteProblems";
import { closeRoomInvitations } from "../lib/closeInvitations";
import { roomFailure, roomProblem } from "../lib/roomFailure";
import type { VolunteerGroup } from "../lib/peerRoom";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  onRoomConnection,
  roomConfiguration,
  requiresDirectConsent,
  inviterOnlyPreference,
  addressLookupPreference,
  recoveryPreference,
  fastReloadPreference,
  offlineTextPreference,
  volunteerTextPreference,
  adaptiveMediaPreference,
} from "../lib/roomConnection";
import { roomDelivery } from "../lib/roomDelivery";
import { RoomDraft } from "../lib/roomDraft";
import {
  fileAudience,
  sendFileBatch,
  updateReceiving,
  type FailedFile,
  type ReceivingFile,
  type SendingFile,
} from "../lib/roomFileBatch";
import { shortPeerId } from "../lib/roomPeople";
import { useRoomLookup } from "./useRoomLookup";
import type { ServerDescriptor } from "@p2party/protocol";

/**
 * How long an entry by link or by words keeps trying by itself before the
 * page offers Try again: long enough for the private introduction, the
 * backup way after its head start and one retry with backoff.
 */
const ENTRY_PATIENCE_MS = 60_000;
/** The transcript keeps this many messages on the page at once. */
const GROUP_HISTORY_LIMIT = 100;
const PERMISSIONS_CHANGED =
  "Your saved permissions changed. Open the room link again to join.";
/** A room or a join kept across a reload from before a purge, by how the
 * visitor came in. */
const PERMISSIONS_CLEARED: Record<EntryWay, string> = {
  link: "Room permissions were cleared. Open the link to join again.",
  words: "Room permissions were cleared. Type the words and PIN to join again.",
};

type Session = Awaited<ReturnType<typeof createDynamicGroup>>;
/** The name a member chose, or the start of their identity, as every
 * room's rows label someone who gave none. */
export const memberLabel = (member: DynamicGroupContact) =>
  member.name || shortPeerId(member.identity);
/**
 * A message as this page shows it: the SDK's record, with who sent it and
 * when this tab saw it. The SDK's history and reload store keep every field a
 * page adds to a message.
 */
export type RoomMessage = GroupChatMessage & { from: string; time: number };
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
    const name = memberLabel(member);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const names = new Map<string, string>();
  for (const member of members) {
    const name = memberLabel(member);
    names.set(
      member.identity,
      counts.get(name) === 1
        ? name
        : name + " · " + shortPeerId(member.identity),
    );
  }
  return names;
}
const readableLabel = (identity: string, state: ChatState | null) =>
  state?.names.get(identity) ?? shortPeerId(identity);

/** What this browser's agreement to an invitation is recorded under. */
const invitationBindings = (entry: GroupEntry | undefined) =>
  entry && [
    JSON.stringify([
      "p2party/member-invitation-consent/v2",
      groupEntryLink(entry),
    ]),
  ];

export interface PeerRoomSessionOptions {
  /** A hand-carried invitation to answer. */
  offer?: DynamicGroupInvite;
  /** A room link to join through an introduction. */
  entry?: GroupEntry;
  /** A room this tab had open before it reloaded. */
  handoff?: GroupHandoff;
  /** The identity this tab began joining `entry` or `door` with, before it
   * reloaded. */
  kept?: SeatHandoff;
  initialLookup?: RoomLookupSession;
  volunteer?: VolunteerGroup;
  /** The saved client: no introduction servers, invitations by hand. */
  offline?: boolean;
  /** Start without a setup step when nothing needs an answer. */
  startOnOpen?: boolean;
  /** Create: let people join with words and a PIN from the start. */
  words?: boolean;
  /** Join with a room's two words and four PIN words, as typed. */
  door?: { name: string; pin: string };
  /** The visitor left: the room is over for this tab. */
  onClose: () => void;
}

/** A file on its way in or out, as the transcript shows it. */
export type FileProgress = {
  name: string;
  size: number;
  /** 0-100; null while an outgoing file is still being prepared. */
  percent: number | null;
  /** Who is sending it, for a file on its way in, and how the room names
   * them. */
  from?: string;
  sender?: string;
};

/**
 * One room kept by its members, in this tab: its state and what the visitor
 * can do in it. The hook owns the session from the first tap to Leave and
 * draws nothing; components/PeerRoom turns it into the room page's view.
 */
export function usePeerRoomSession({
  offer,
  entry,
  handoff,
  kept,
  initialLookup,
  volunteer,
  offline = false,
  startOnOpen = false,
  words = !offline,
  door,
  onClose,
}: PeerRoomSessionOptions) {
  const [name, setName] = useState("");
  const [config, setConfig] = useState(() => {
    const discovery =
      handoff?.discovery ??
      (offline || offer || volunteer ? "exchange" : "blind");
    const savedRecovery =
      handoff?.recovery ??
      entry?.recovery ??
      (!offline && !offer && !volunteer && discovery === "blind"
        ? recoveryPreference()
        : undefined);
    return roomConfiguration(discovery, {
      ...(savedRecovery === undefined
        ? {}
        : { recovery: savedRecovery ? "blind" : "peers" }),
      lookup:
        (entry?.authority?.lookup ?? entry?.lookup ?? offer?.lookup)?.policy
          .mode === "never"
          ? false
          : (handoff?.lookup ??
            (!offline &&
              addressLookupPreference() &&
              (!volunteer || !!offer?.lookup))),
      inviterOnly: handoff?.inviterOnly ?? inviterOnlyPreference(),
      service:
        handoff?.custom ??
        (entry?.service?.kind === "custom" ||
        entry?.service?.kind === "operators"
          ? entry.service
          : !offline && !entry && !offer && !handoff && !volunteer && !door
            ? savedOperators()
            : undefined),
    });
  });
  const { discovery, lookup: networkHelp, inviterOnly } = config;
  const recovery = config.recovery === "blind";
  const manualRoom = discovery === "exchange" && !volunteer;
  const [textChoice] = useState(offlineTextPreference);
  const offlineTexts =
    textChoice &&
    !offline &&
    !volunteer &&
    discovery === "blind" &&
    config.service?.kind !== "custom" &&
    config.service?.kind !== "operators";
  const canIssueInvitation = offline || manualRoom || discovery === "blind";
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
      bindings: invitationBindings(entry),
    };
  }, [entry, config, offline]);
  const { operators, introductionConsent, bindings } = route;
  const savedInvitation = useInvitationConsent(
    bindings,
    entry?.authority?.anchor,
  );
  const needsInvitationTap = !!entry && savedInvitation.status !== "accepted";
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
    signedLookup?.policy ?? automaticLookup,
    savedInvitation.status === "accepted",
    handoff?.lookupSession ?? initialLookup,
    undefined,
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
  /**
   * This tab joins the invitation as one identity from its first try on,
   * kept in the vault. A second try, by itself or on Try again, and the tab
   * after a reload return as that identity, with the name it gave: a room
   * that had already added it gives it its own seat, where a new identity
   * would be a second member. `until` is when the room stops holding a seat
   * nobody took.
   */
  const seat = useRef<{ until: number; name?: string } | null>(null);
  /** Every attempt of one entry joins as this identity (see `seat`). */
  const joinSeat = useRef<JoinSeat | null>(null);
  /** Which attempt's room speaks: a room an entry gave up on says nothing. */
  const roomAttempt = useRef(0);
  /** An entry's attempts are in flight: their rooms open and close. */
  const entering = useRef(false);
  const keptClaimed = useRef(false);
  const [canRestore, setCanRestore] = useState(false);
  const resumingFile = useRef<AbortController | null>(null);
  const [resumedBytes, setResumedBytes] = useState<number | null>(null);
  const [invitation, setInvitation] = useState<GroupEntry | null>(null);
  const [step, setStep] = useState("");
  const [problem, setProblem] = useState<ConnectionProblem>();
  const introduction = useRef<AbortController | null>(null);
  const operatorCheck = useRef<AbortController | null>(null);
  const isGuest = !!(offer || entry || door);
  useEffect(() => {
    openConnectionInvitation("members");
  }, [offer, entry]);
  const restrictDirect = (isGuest || !!handoff) && inviterOnly;
  const confirmHostChange = !!entry?.authority && inviterOnly;
  const autoStart = startOnOpen && !confirmHostChange;
  const needsDirectConsent = useSyncExternalStore(
    onRoomConnection,
    () => !offline && requiresDirectConsent(),
    () => false,
  );
  const [starting, setStarting] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [startFailure, setStartFailure] = useState("");
  const [retryable, setRetryable] = useState(true);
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
  const pendingSaves = useRef(new Map<string, number>());
  const [receiving, setReceiving] = useState<Record<string, ReceivingFile>>({});
  const outgoing = useRef<AbortController | null>(null);
  const [sending, setSending] = useState<SendingFile | null>(null);
  const [failedFiles, setFailedFiles] = useState<FailedFile[]>([]);
  const [sendError, setSendError] = useState("");
  const discardOutgoing = async () => {
    const store = vault.current;
    try {
      await store?.drop("outgoing");
    } catch {
      if (vault.current === store)
        setSendError(
          "This browser could not clear the transfer. It may resume on reload.",
        );
    }
  };
  const [draft] = useState(() => new RoomDraft());
  const clearNotice = useCallback(() => setNotice(""), []);
  const clearSendError = useCallback(() => setSendError(""), []);
  const clearHostNotice = useCallback(() => setHandoffHost(null), []);
  const [messageCount, setMessageCount] = useState(0);
  const [olderStart, setOlderStart] = useState<number | null>(null);
  const newestStart = Math.max(0, messageCount - GROUP_HISTORY_LIMIT);
  const start = olderStart ?? newestStart;
  const end = Math.min(messageCount, start + GROUP_HISTORY_LIMIT);
  const page = useMemo(() => log.window(start, end), [log, start, end]);
  const [loadedPage, setLoadedPage] = useState<{
    page: readonly GroupChatMessage[];
    rows: readonly GroupChatMessage[];
  }>();
  const visibleMessages = loadedPage?.page === page ? loadedPage.rows : page;
  useEffect(() => {
    const store = vault.current;
    if (!store || page.length === end - start) return;
    const controller = new AbortController();
    void log
      .loadWindow(store, start, end, controller.signal)
      .then(({ failed }) => {
        if (controller.signal.aborted || vault.current !== store) return;
        setLoadedPage({ page, rows: log.window(start, end) });
        if (failed)
          setNotice(
            "This browser could not load some saved files on this page.",
          );
      });
    return () => controller.abort();
  }, [log, page, start, end]);
  const session = useRef<Session | null>(null);
  const [activeGroup, setActiveGroup] = useState<Session | null>(null);
  const calls = activeGroup?.calls;
  /** A link to another member has been live since this page opened. */
  const [linkedOnce, setLinkedOnce] = useState(false);
  const version = useRef(0);
  const latest = useRef<ChatState | null>(null);
  const working = useRef(false);
  const clearHistory = useCallback(
    (keep = false) => {
      if (!keep) markRoomRead();
      draft.clear();
      log.clear();
      setLoadedPage(undefined);
      pendingSaves.current = new Map();
      setMessageCount(0);
      setOlderStart(null);
      setReceiving({});
      setSending(null);
      setFailedFiles([]);
      setResumedBytes(null);
    },
    [draft, log],
  );
  const stop = useCallback(
    (keep = false, betweenTries = false) => {
      version.current++;
      operatorCheck.current?.abort();
      introduction.current?.abort();
      const handle = session.current;
      session.current = null;
      setActiveGroup(null);
      handle?.close();
      if (handle || working.current) volunteer?.channel.close();
      resumingFile.current?.abort();
      resumingFile.current = null;
      outgoing.current?.abort();
      outgoing.current = null;
      // Between two tries at one invitation the tab keeps its identity, and
      // the vault that holds it for a reload.
      if (!betweenTries) {
        // A vault closed for good takes its reload record with it.
        const record = keep ? undefined : vault.current?.snapshot({});
        if (record) dropGroupHandoff(record.id);
        vault.current?.close(keep);
        vault.current = undefined;
        seat.current = null;
        joinSeat.current = null;
      }
      latest.current = null;
      clearHistory(keep);
    },
    [clearHistory, volunteer],
  );
  const sessionGeneration = useRef<string | null>(null);
  /** The document is going away, as on a reload. */
  const leavingPage = useRef(false);
  const rememberOnDevice = useSyncExternalStore(
    onRememberRooms,
    rememberRoomsEnabled,
    () => false,
  );
  const keepTab = (renew = false, explicit = false) => {
    if (
      !sessionGeneration.current ||
      currentInvitationGeneration() !== sessionGeneration.current
    )
      return false;
    // Back from a reload and not in the room yet: the record this document
    // came back with still describes the room, under the vault's new claim.
    const state = session.current
      ? session.current.checkpoint()
      : handoff && vault.current
        ? handoff.state
        : undefined;
    // A member's room, or a join this tab has not seen through: by a link,
    // or by words, which go in the record in place of a link (WordsSeat).
    const joining: SeatHandoff["joining"] | undefined =
      (entry || door) && seat.current
        ? {
            until: seat.current.until,
            version: ROLLING_VERSION,
            link: entry ? groupEntryLink(entry) : "",
          }
        : undefined;
    const saved = state
      ? { state }
      : joining && { joining, ...(!entry && door && { words: door }) };
    return !!(
      saved &&
      vault.current &&
      saveGroupHandoff(
        vault.current,
        {
          ...saved,
          firstUnread: renew ? handoff?.firstUnread : roomUnread()?.first,
          consentGeneration: sessionGeneration.current,
          offlineTexts,
          discovery,
          recovery,
          lookup: networkHelp,
          lookupSession: sessionLookup.current,
          inviterOnly,
          custom:
            config.service?.kind === "custom" ||
            config.service?.kind === "operators"
              ? config.service
              : undefined,
        },
        renew,
        explicit,
      )
    );
  };
  const saveTab = useEffectEvent(() => keepTab());
  useEffect(() => {
    const renew = (e: Event) => {
      if (e.isTrusted) vault.current?.renew();
    };
    const leave = () => {
      leavingPage.current = true;
      stop(saveTab());
      setStopped(true);
      setGuestReply("");
      setPending(null);
    };
    const back = () => {
      leavingPage.current = false;
    };
    window.addEventListener("pagehide", leave);
    window.addEventListener("pageshow", back);
    window.addEventListener("pointerdown", renew, { passive: true });
    window.addEventListener("keydown", renew);
    window.addEventListener("wheel", renew, { passive: true });
    return () => {
      window.removeEventListener("pagehide", leave);
      window.removeEventListener("pageshow", back);
      window.removeEventListener("pointerdown", renew);
      window.removeEventListener("keydown", renew);
      window.removeEventListener("wheel", renew);
      stop();
    };
  }, [stop]);
  const admitted = Boolean(own && snapshot?.names.has(own.identity));
  /** In the room: leaving it tells the others first. */
  const active = admitted && !stopped;
  const [leaving, setLeaving] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  const pendingLeave = useRef(false);
  const saveAndClose = async () => {
    if (pendingLeave.current || !active) return;
    pendingLeave.current = true;
    const token = version.current;
    try {
      await prepareRememberRoom();
      if (version.current !== token || !session.current) return;
      if (!keepTab(false, true)) throw Error("No saved checkpoint.");
    } catch {
      if (version.current === token) {
        setNotice(
          "Couldn’t save this room. Keep this tab open and check your storage settings.",
        );
      }
      return;
    } finally {
      pendingLeave.current = false;
    }
    // Never let a live room advance after handing its seat to another tab.
    stop(true);
    markRoomRead();
    onClose();
  };
  /** Leave, telling the others first. True once this tab has left. */
  const leave = async (): Promise<boolean> => {
    if (pendingLeave.current) return false;
    pendingLeave.current = true;
    if (active && !unconfirmed) {
      setLeaving(true);
      try {
        await session.current?.leave();
      } catch {
        // The room has not confirmed it. A second press leaves regardless.
        pendingLeave.current = false;
        setLeaving(false);
        setUnconfirmed(true);
        return false;
      }
    }
    onClose();
    return true;
  };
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
    const retry = transferId ? pendingSaves.current.get(transferId) : undefined;
    if (!retry && transferId && log.hasFile(transferId)) return;
    const message: Omit<RoomMessage, "id"> = {
      from: sender,
      sender: readableLabel(sender, latest.current),
      mine: sender === session.current?.contact.identity,
      text,
      attachment,
      transferId,
      time: Date.now(),
    };
    const id = retry ?? log.append(message);
    if (!retry) {
      setMessageCount(id);
      if (!offline && !attachment) {
        if (message.mine) markRoomRead();
        // A pickup from an absent sender is new even if this tab is
        // focused while the conversation is reconnecting.
        else
          void alertRoomText(
            id,
            !!latest.current?.reachable.includes(sender),
          ).catch(() => {});
      }
    }
    if (transferId && (attachment || !message.mine) && vault.current) {
      const pending = pendingSaves.current;
      pending.set(transferId, id);
      return vault.current.append(log.window(id - 1, id)[0]).then(
        () => {
          pending.delete(transferId);
        },
        (error: unknown) => {
          setNotice(
            attachment
              ? "This browser could not save the received file for refresh. Download your copy while the room is open."
              : "This browser could not save the latest message for refresh.",
          );
          throw error;
        },
      );
    }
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
        onStep: (report) => {
          if (!controller.signal.aborted) {
            setStep(reportWords(report));
            setProblem(report.problem);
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
            const { problem, words } = roomProblem(cause);
            setInvitation(null);
            setStep("");
            setProblem(problem);
            setNotice(words);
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
  // A member coming back is seated only once the SDK has proven its key.
  // A host back from a reload answers its members' returns once the SDK has
  // found no successor (`answeringReturns`, in releases after 0.1.7), though
  // it still checks its head and admits nobody new.
  const answeringReturns = (
    snapshot as (typeof snapshot & { answeringReturns?: true }) | null
  )?.answeringReturns;
  const canAnswerReturn =
    recovery &&
    (!snapshot?.checkingReturnHead || answeringReturns) &&
    snapshot?.reusableInvitation;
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
  const prepareInvite = async (
    group: Session,
    token: number,
    byHand = discovery === "exchange",
  ) => {
    if (!canIssueInvitation) return;
    setPending(null);
    setExpired(false);
    setBusy(true);
    setNotice("");
    try {
      if (!byHand) {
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
      const view = group.view();
      if (view?.invitation && !view.reusableInvitation)
        throw Error("A single-use link is pending.");
      const card = await group.createInvite(undefined, view?.invitation);
      if (version.current === token) {
        setExpired(false);
        setPending(card);
      }
    } catch {
      if (version.current === token)
        setNotice(
          byHand
            ? "Couldn’t make a room code. Check that the room can reach its members, then try again."
            : "Couldn’t make a link. Check that the room can reach its members, then try again.",
        );
    } finally {
      if (version.current === token) {
        working.current = false;
        setBusy(false);
      }
    }
  };
  const timeline = useRef<ReturnType<typeof beginConnectionTimeline>>(null);
  const begin = async (explicitJoin = false) => {
    if (working.current || session.current || stopped) return;
    if (!lookup || lookup.error) return;
    // A room or a join this tab kept across a reload returns only under the
    // permissions it was kept with: after a purge it contacts nobody.
    const returning = handoff ?? kept;
    if (
      returning &&
      returning.consentGeneration !== currentInvitationGeneration()
    ) {
      dropGroupHandoff(returning.id);
      setRetryable(false);
      setStartFailure(PERMISSIONS_CLEARED[door && !entry ? "words" : "link"]);
      return;
    }
    if (
      entry &&
      (savedInvitation.checking ||
        (!explicitJoin && savedInvitation.readStatus() !== "accepted"))
    )
      return;
    // Load the pinned introduction assets while this entry prepares the room
    // and books its opening. Loading them contacts only the website.
    if (!offline && (entry || (!isGuest && config.discovery === "blind")))
      void import("../lib/roomServices")
        .then((s) => s.loadBlindRendezvous())
        .catch(() => {});
    const attempt = beginConnectionTimeline("members");
    timeline.current = attempt;
    if (!offline && requiresDirectConsent()) {
      setNotice("Allow direct connections to continue.");
      return;
    }
    if (
      (offer && rollingInviteExpired(offer)) ||
      (entry && expiredGroupEntry(entry))
    ) {
      setExpired(true);
      setStartFailure(connectionProblemWords.expired);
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
    setRetryable(true);
    setProblem(undefined);
    setNotice("");
    const token = ++version.current;
    try {
      const approvalGeneration = await startInvitationGeneration();
      if (version.current !== token) return;
      sessionGeneration.current = approvalGeneration;
      if (version.current !== token) return;
      if (offlineTexts) void prepareRememberRoom().catch(() => {});
      const restored = handoff
        ? await GroupReload.restore(
            handoff,
            reloadLifetime(handoff.offlineTexts),
            reloadLifetime(offlineTexts),
          ).catch((error: unknown) => {
            // Spent or expired: a later reload must not try it again.
            dropGroupHandoff(handoff.id);
            throw error;
          })
        : undefined;
      if (version.current !== token) {
        if (restored && leavingPage.current) {
          // The page went away while its vault opened: the next document
          // gets the room, under the claim this one has just been given.
          vault.current = restored.vault;
          const kept = keepTab();
          vault.current = undefined;
          if (!kept) dropGroupHandoff(handoff!.id);
          restored.vault.close(kept);
        } else {
          if (handoff) dropGroupHandoff(handoff.id);
          restored?.vault.close();
        }
        return;
      }
      if (restored) {
        vault.current = restored.vault;
        // Opening the vault spent its claim. Keep the room where a second
        // reload finds it while this one is still reconnecting.
        keepTab(true);
        setCanRestore(true);
        const messages = await restored.vault.messageIndex();
        if (version.current !== token) return;
        const total = log.restore(messages);
        if (roomAlertMode() !== "off")
          restoreRoomUnread(handoff?.firstUnread, messages);
        setMessageCount(total);
      }
      if ((entry || door) && kept && !keptClaimed.current) {
        keptClaimed.current = true;
        const saved = await GroupReload.restore(
          kept,
          reloadLifetime(kept.offlineTexts),
          reloadLifetime(offlineTexts),
        ).catch(() => undefined);
        if (version.current !== token) {
          saved?.vault.close();
          return;
        }
        if (saved) {
          vault.current = saved.vault;
          seat.current = { until: kept.joining.until };
        }
      }
      // A session wipes its identity when it closes, so each try reads the
      // kept one from the vault, and gives the room the name it gave first.
      const own =
        seat.current && freshRoomReload(seat.current.until) && vault.current
          ? await vault.current.own().catch(() => undefined)
          : undefined;
      if (version.current !== token) return;
      // Past its time, or unreadable, the kept identity is of no use to the
      // room: start anew.
      if (seat.current && !own) {
        vault.current?.close();
        vault.current = undefined;
        seat.current = null;
      }
      const joinName = own ? seat.current?.name : displayName;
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
          throw new RoomRefusal(
            "This room link changed. Ask the host for a new link.",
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
      /** The visitor still allows the address lookup after an introduction
       * (`afterIntroduction`), under the permissions this attempt began
       * with. Both the introduction's operator and the door's ask it. */
      const introducedLookupAllowed = () =>
        !!afterIntroduction &&
        version.current === token &&
        currentInvitationGeneration() === approvalGeneration &&
        hasServerConsent(introductionLookupConsent(afterIntroduction));
      const doorOptions: DynamicGroupDoorOptions | undefined =
        offline || manualRoom
          ? undefined
          : {
              instances: serverInstances,
              onNotice: (notice) => {
                if (version.current === token)
                  setNotice(wordsNoticeWords[notice]);
              },
            };
      /**
       * This browser's room, for one attempt of an entry (joinByLink and
       * enterThroughDoor make one per attempt, as the same identity) or for
       * the whole visit. Only the latest attempt's room speaks.
       */
      const openRoom = async (
        roomId: string,
        identity: typeof own,
        roomDoor: DynamicGroupDoorOptions | undefined = doorOptions,
      ) => {
        const current = ++roomAttempt.current;
        const speaks = () =>
          version.current === token && roomAttempt.current === current;
        const group = await createDynamicGroup({
          groupId: roomId,
          ...(offlineTexts &&
            hostedTextOptions(
              () =>
                speaks() &&
                currentInvitationGeneration() === approvalGeneration &&
                introductionConsent.every(hasServerConsent),
              volunteerTextPreference(),
            )),
          founder: !isGuest && !restored,
          ...(roomDoor && { door: roomDoor }),
          recovery,
          fastGuestReload: fastReloadPreference(),
          adaptiveMedia: adaptiveMediaPreference(),
          recoveryOperators: operators,
          verifyIntroducers: async (pair, signal) => {
            await checkPair(pair, signal);
          },
          restored:
            restored && handoff
              ? { ...restored, state: handoff.state }
              : identity,
          storage: async (identity, cert) => {
            if (entry || door)
              seat.current ??= {
                until: roomReloadDeadline(),
                ...(joinName && { name: joinName }),
              };
            if (vault.current) {
              setCanRestore(true);
              return vault.current;
            }
            if (offline) return;
            const store = await GroupReload.create(
              identity,
              cert,
              reloadLifetime(offlineTexts),
            ).catch(() => undefined);
            if (version.current !== token) {
              store?.close();
              return;
            }
            vault.current = store;
            setCanRestore(!!store);
            if (!store && offlineTexts)
              setNotice(
                "Browser storage is unavailable. Keep this tab open. Offline text delivery is off for this room.",
              );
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
              throw new RoomRefusal(PERMISSIONS_CHANGED);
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
              throw new RoomRefusal(PERMISSIONS_CHANGED);
            sessionLookup.current = {
              policy: lookup.policy,
              afterIntroduction,
            };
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
                throw new RoomRefusal(PERMISSIONS_CHANGED);
              setNotice(
                "Couldn’t check the address lookup. Trying without it; some networks may not connect.",
              );
              return [];
            }
          },
          ...(afterIntroduction && {
            confirmIntroducedLookup: async (
              stores: readonly string[],
              signal: AbortSignal,
            ) => {
              if (!introducedLookupAllowed()) return [];
              try {
                const urls = await confirmedIntroductionUrls(
                  afterIntroduction,
                  stores,
                  signal,
                  await verifiedPair,
                );
                return introducedLookupAllowed() ? urls : [];
              } catch {
                signal.throwIfAborted();
                if (introducedLookupAllowed())
                  setNotice(
                    "Couldn’t check the address lookup. Trying without it; some networks may not connect.",
                  );
                return [];
              }
            },
            // The operators whose door this browser knocked at or held for
            // this room: the lookup server of the one the visitor agreed to.
            confirmContactedLookup: (entries) =>
              introducedLookupAllowed()
                ? consentedLookupUrls(afterIntroduction, entries)
                : [],
          }),
          ...(joinName ? { name: joinName } : {}),
          onState: (next) => {
            if (!speaks()) return;
            if (next.connected.length) setLinkedOnce(true);
            const previous = latest.current;
            if (
              next.reachable.some(
                (member) => !previous?.reachable.includes(member),
              )
            )
              setNotice((current) =>
                current === connectionProblemWords["introduction-ended"]
                  ? ""
                  : current,
              );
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
            const outside = !view.names.has(
              session.current?.contact.identity ?? "",
            );
            // An entry closes the room of an attempt that failed and opens
            // another, or reports the failure: neither means this tab left.
            if (next.phase === "closed" && entering.current) return;
            if (next.phase === "closed") {
              clearHistory();
              setStopped(true);
              setPending(null);
              setGuestReply("");
            } else if (offer && next.phase === "unavailable" && outside)
              setGuestReply("");
            else if (next.phase === "ready") setGuestReply("");
          },
          onMessage: ({ from, text, id }) => {
            if (speaks()) return append(from, text, undefined, id);
          },
          onFile: async (from, progress, transferId) => {
            if (!speaks()) {
              if (progress?.file)
                throw Error("The room closed before file handoff.");
              return;
            }
            const file = progress?.file;
            let saved;
            if (file) {
              // Keep a copy independent of the SDK's transfer storage.
              // Stream it into a browser-owned Blob so the visible card can be
              // opened or downloaded later, including before the first reload.
              const blob = await new Response(file.stream())
                .blob()
                .catch((error: unknown) => {
                  if (speaks())
                    setNotice(
                      "This browser could not read the received file. Ask the sender to retry.",
                    );
                  throw error;
                });
              if (!speaks())
                throw Error("The room closed before file handoff.");
              const kept = new File([blob], file.name, {
                type: file.type,
                lastModified: file.lastModified,
              });
              saved = append(
                from,
                "",
                { file: kept, mimeType: progress.mimeType },
                transferId,
              );
            }
            const sender = readableLabel(from, latest.current);
            setReceiving((previous) =>
              updateReceiving(
                previous,
                transferId ?? from,
                from,
                sender,
                file || !progress ? undefined : progress,
              ),
            );
            return saved;
          },
          onError: (problem) => {
            if (
              speaks() &&
              !(problem === "seat-lost" && latest.current?.reconnecting)
            )
              setNotice(connectionProblemWords[problem]);
          },
        });
        if (!speaks()) {
          group.close();
          throw new DOMException("A later attempt took over.", "AbortError");
        }
        session.current = group;
        setActiveGroup(group);
        if (
          currentInvitationGeneration() !== approvalGeneration ||
          ((invited || operators) && !consent.every(hasServerConsent)) ||
          (entry &&
            !explicitJoin &&
            savedInvitation.readStatus() !== "accepted")
        )
          throw new RoomRefusal(PERMISSIONS_CHANGED);
        setOwn(group.contact);
        return group;
      };
      if (restored) {
        const group = await openRoom(groupId, undefined);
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
          .catch(async () => {
            if (version.current !== token) return;
            if (resume.signal.aborted) {
              await discardOutgoing();
              return;
            }
            setNotice("Could not resume the file.");
          })
          .finally(() => {
            if (version.current === token) {
              setResumedBytes(null);
              resumingFile.current = null;
            }
          });
        if (
          canIssueInvitation &&
          handoff?.state.chain.certificates.length === 0
        )
          await prepareInvite(group, token);
      } else if (entry) {
        const controller = new AbortController();
        introduction.current = controller;
        joinSeat.current ??=
          own && vault.current ? vault.current : memorySeat();
        entering.current = true;
        const joined = await joinByLink({
          entry,
          room: (identity) => openRoom(entry.groupId, identity),
          seat: joinSeat.current,
          instances: offline ? [] : await serverInstances(),
          lookup: networkHelp,
          lookupUrls: selectedLookup ? [selectedLookup.url] : [],
          patienceMs: ENTRY_PATIENCE_MS,
          signal: controller.signal,
          onStep: (step, report) => {
            if (version.current !== token) return;
            setStep(
              stepWords("link", step, reportWords(report), report?.problem),
            );
            setProblem(report?.problem);
          },
          introduce: (options) =>
            enterGroup({
              ...options,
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
            }),
        });
        entering.current = false;
        if (version.current !== token) return;
        session.current = joined.group;
        setActiveGroup(joined.group);
        setOwn(joined.group.contact);
        setStep("");
      } else if (door) {
        const controller = new AbortController();
        introduction.current = controller;
        // The words find the room before it is made, so the identity goes
        // to the reload store at once: a reload at any step of the join
        // comes back as it (saveTab).
        if (!vault.current && !offline) {
          const first = await memorySeat().own();
          vault.current = await GroupReload.create(
            first.identity,
            first.certificate,
            reloadLifetime(offlineTexts),
          ).catch(() => undefined);
          if (version.current !== token) return;
        }
        if (vault.current)
          seat.current ??= {
            until: roomReloadDeadline(),
            ...(joinName && { name: joinName }),
          };
        joinSeat.current ??= vault.current ?? memorySeat();
        entering.current = true;
        await enterThroughDoor({
          name: door.name,
          pin: door.pin,
          instances: await serverInstances(),
          // Coming in by the words is not consent to keep them available:
          // the member who turned them on holds them.
          group: (invite, origin, keys, identity) =>
            openRoom(invite.groupId, identity, {
              instances: serverInstances,
              ...doorOptions,
              entered: {
                origin,
                name: door.name,
                words: door.pin,
                keys,
                holdDoor: false,
              },
            }),
          seatFor: joinSeat.current,
          patienceMs: ENTRY_PATIENCE_MS,
          signal: controller.signal,
          onStep: (step, report) => {
            if (version.current === token)
              setStep(
                stepWords("words", step, reportWords(report), report?.problem),
              );
          },
        });
        entering.current = false;
        // The room that admitted this browser is the one openRoom made for
        // that attempt, and holds the session already.
        if (version.current !== token) return;
        setStep("");
      } else if (volunteer && !offer) {
        const group = await openRoom(groupId, own);
        setStep("Exchanging room connection details through the volunteer…");
        const card = await group.createInvite();
        await volunteer.channel.send(rollingInviteLink(card));
        const answer = readRollingReply(
          await volunteer.channel.receive(),
          card,
        );
        await group.acceptAnswer(answer, answer.member);
      } else if (offer) {
        const group = await openRoom(groupId, own);
        const answer = await group.answerInvite(offer, offer.coordinator);
        if (version.current === token) {
          const reply = rollingReplyText(answer, offer);
          if (volunteer) {
            setStep("Connecting directly to the group…");
            await volunteer.channel.send(reply);
          } else setGuestReply(reply);
        }
      } else {
        const group = await openRoom(
          groupId,
          own,
          doorOptions && (words ? { ...doorOptions, open: true } : doorOptions),
        );
        await prepareInvite(group, token);
      }
    } catch (error) {
      entering.current = false;
      if (version.current === token) {
        // The attempt has ended: the page says so, and what to do now.
        const failure = roomFailure(
          error,
          entry ? "link" : door ? "words" : undefined,
        );
        stop(false, !!(entry || door));
        working.current = false;
        setOwn(null);
        setSnapshot(null);
        setCanRestore(false);
        setStep("");
        // An entry has already tried again by itself: what is left is the
        // visitor's Try again, where another attempt can help.
        setStarting(false);
        setProblem(failure.problem);
        setRetryable(failure.retry);
        setStartFailure(failure.words);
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
  const [closingInvitations, setClosingInvitations] = useState(false);
  const [invitationReport, setInvitationReport] = useState("");
  const invite = async (byHand = discovery === "exchange") => {
    const group = session.current;
    if (!group || working.current || !latest.current?.canInvite) return;
    working.current = true;
    setInvitationReport("");
    await prepareInvite(group, version.current, byHand);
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
    setInvitationReport("");
    setBusy(true);
    setNotice("");
    const revokingLink = latest.current?.reusableInvitation;
    try {
      if (pending) {
        group.cancelInvite(pending.id);
        setPending(null);
        setExpired(false);
        return;
      }
      group.cancelInvite();
      if (latest.current?.invitation) await group.setIntroduction(null);
      introduction.current?.abort();
      setInvitation(null);
      setStep("");
      if (revokingLink && version.current === token)
        setNotice("Link revoked. Everyone here can keep chatting.");
      if (version.current === token) {
        setPending(null);
        setExpired(false);
      }
    } catch {
      if (version.current === token)
        setNotice("The room is confirming a change. Try again in a moment.");
    } finally {
      if (version.current === token) {
        working.current = false;
        setBusy(false);
      }
    }
  };
  const [wordsBusy, setWordsBusy] = useState(false);
  const closeInvitations = async () => {
    const group = session.current,
      token = version.current;
    if (
      !group ||
      !isCoordinator ||
      working.current ||
      wordsBusy ||
      latest.current?.door?.pending
    )
      return;
    const current = () =>
      session.current === group && version.current === token;
    working.current = true;
    setClosingInvitations(true);
    setBusy(true);
    setWordsBusy(true);
    setNotice("");
    setInvitationReport("");
    try {
      const report = await closeRoomInvitations(group, {
        current,
        clearCode: () => {
          setPending(null);
          setExpired(false);
        },
        stopLink: () => {
          introduction.current?.abort();
          setInvitation(null);
          setStep("");
        },
      });
      if (current()) {
        setInvitationReport(report);
        setNotice(report);
      }
    } finally {
      if (current()) {
        working.current = false;
        setWordsBusy(false);
        setBusy(false);
        setClosingInvitations(false);
      }
    }
  };
  /**
   * Turn joining by words and a PIN on or off. Only the member managing
   * invitations may turn it on: it holds the words at our server, so the
   * choice is theirs. Anyone may turn it off.
   */
  const setWords = async (on: boolean) => {
    const group = session.current,
      token = version.current;
    if (!group || wordsBusy) return;
    setInvitationReport("");
    setWordsBusy(true);
    setNotice("");
    try {
      await group.setDoor(on);
    } catch {
      if (version.current === token)
        setNotice("The room is confirming a change. Try again in a moment.");
    } finally {
      if (version.current === token) setWordsBusy(false);
    }
  };
  const coordinator = snapshot?.coordinator;
  const isHost = !!own && coordinator === own.identity;
  const shareUrl = useMemo(
    () => (invitation ? roomLink(groupEntryLink(invitation)) : undefined),
    [invitation],
  );
  // The certified ticket survives a listener restarting after an admission.
  // Read its public link only when the ticket changes, outside message delivery.
  const roomAddress = useMemo(() => {
    if (!activeGroup) return;
    let link: string | undefined;
    if (currentTicket && contactReady && snapshot?.reusableInvitation)
      link = activeGroup.checkpoint()?.introduction?.link;
    const id = activeGroup.groupId;
    return {
      id,
      fragment: link ? siteRoomFragment(new URL(link).hash) : "#room=" + id,
    };
  }, [activeGroup, currentTicket, contactReady, snapshot?.reusableInvitation]);
  const reusableLink = !!invitation && reusableGroupEntry(invitation);
  const openTicket =
    !!currentTicket && !!contactReady && currentTicket !== unusableTicket;
  const canSend = admitted && snapshot?.canSend === true;
  const canQueueText = admitted && snapshot?.canQueueText === true;
  const joined = Boolean(
    admitted &&
    snapshot &&
    !["waiting", "joining", "closed"].includes(snapshot.phase),
  );
  const staleInvite = !admitting && (expired || !!snapshot?.canInvite);
  const sendText = async (draft: string) => {
    const group = session.current,
      text = draft.trim();
    if (!group || !own || !(canSend || canQueueText) || !text) return false;
    if (new TextEncoder().encode(text).length > ROLLING_TEXT_BYTES) {
      setSendError("This message is too long. Split it into shorter messages.");
      return false;
    }
    setSendError("");
    try {
      await group.send(text, (id) => {
        if (session.current === group) {
          setOlderStart(null);
          void append(own.identity, text, undefined, id);
        }
      });
      return true;
    } catch {
      setSendError("Delivery could not be confirmed. Check the connection.");
      return false;
    }
  };
  const dismissFile = (id: string) =>
    setFailedFiles((prior) => prior.filter((item) => item.id !== id));
  const sendFiles = async (selected: File[], retry?: FailedFile) => {
    const group = session.current;
    const audience = retry
      ? retry.audience
      : fileAudience(snapshot ?? undefined);
    if (!group || !audience || outgoing.current || !canSend || !selected.length)
      return;
    if (resumingFile.current) {
      setNotice("Wait for the resumed file to finish before sending another.");
      return;
    }
    if (retry) dismissFile(retry.id);
    const controller = new AbortController();
    outgoing.current = controller;
    const current = () =>
      outgoing.current === controller && session.current === group;
    setOlderStart(null);
    setSendError("");
    try {
      await sendFileBatch(selected, {
        audience,
        signal: controller.signal,
        currentAudience: () => fileAudience(group.view()),
        send: async (file, confirmed) => {
          try {
            await group.sendFile(file, controller.signal, confirmed);
          } catch (error) {
            // An explicit stop must not resume on refresh. Closing the tab
            // instead leaves the SDK's job intact for the next document.
            if (current()) await discardOutgoing();
            throw error;
          }
        },
        progress: setSending,
        sent: (file) => {
          if (current())
            void append(group.contact.identity, "", {
              file,
              mimeType: file.type,
            });
        },
        failed: (failure) => {
          if (current()) setFailedFiles((prior) => [...prior, failure]);
        },
      });
      if (current() && controller.signal.aborted)
        setNotice(
          selected.length > 1
            ? "Stopped sending the remaining files."
            : "Transfer stopped.",
        );
    } finally {
      if (outgoing.current === controller) {
        outgoing.current = null;
        setSending(null);
      }
    }
  };

  // What the page shows first, in the order the room needs answers.
  const phase = stopped
    ? "left"
    : startFailure
      ? "failed"
      : !own && !starting && savedInvitation.checking
        ? "checking"
        : !own && !starting && lookup?.error
          ? "lookup-failed"
          : !own &&
              !starting &&
              (!autoStart ||
                needsDirectConsent ||
                needsInvitationTap ||
                (needsServerConsent && !acknowledged))
            ? "setup"
            : !joined && offer && (expired || snapshot?.phase === "unavailable")
              ? "interrupted"
              : !own ||
                  !joined ||
                  (starting &&
                    (!!volunteer || (!!entry && reusableGroupEntry(entry))))
                ? "opening"
                : "live";
  // A tab that has just reloaded has lost nothing yet. It is reconnecting,
  // as the header says, until a link has been live once.
  const everyoneGone =
    snapshot?.phase === "unavailable" &&
    !snapshot.reachable.length &&
    (!handoff || linkedOnce);

  return {
    /** Joining by words and a PIN: its state, and who may change it. */
    words: {
      on: snapshot?.door?.state === "on",
      name: snapshot?.door?.name,
      pin: snapshot?.door?.words,
      /** Waiting for the members to confirm the change. */
      pending: !!snapshot?.door?.pending,
      /** A member who knew them left: they admit nobody until renewed. */
      stale: !!snapshot?.door?.stale,
      busy: wordsBusy,
      set: setWords,
    },
    /** No live path to anyone in a room that has others in it. */
    reconnecting: !!snapshot?.reconnecting,
    recoveryStage: snapshot?.recoveryStage,
    recoveringCount: snapshot?.recovering?.length ?? 0,
    /** Back from a reload: the room has not yet confirmed this member's head. */
    checkingHead: !!snapshot?.checkingReturnHead,
    saveAndClose:
      offlineTexts && canRestore && rememberOnDevice && !unconfirmed
        ? saveAndClose
        : undefined,
    offlineTexts: offlineTexts && canRestore,
    delivery: new Map(
      snapshot?.pendingTexts.map((pending) => [
        pending.id,
        roomDelivery(
          pending,
          (id) => readableLabel(id, snapshot),
          !!snapshot.unconfirmedTexts?.includes(pending.id),
        ),
      ]),
    ),
    unconfirmedTexts: new Set(snapshot?.unconfirmedTexts),
    /** The operator whose relay carries this member's link, while it does. */
    operatorRelay: snapshot?.operatorRelay,
    /** Words and a PIN can be offered: this site knows a server to hold them. */
    canUseWords: !offline && !manualRoom,
    /** The room's link uses servers chosen in Settings; words use ours. */
    chosenServers:
      config.service?.kind === "operators" || config.service?.kind === "custom",
    /** How this visit comes in: by a link, or by words and a PIN. */
    enteringByWords: !!door,
    phase,
    calls: calls && {
      session: calls,
      name: (id: string) => readableLabel(id, snapshot),
      report: setNotice,
    },
    isGuest,
    offline,
    offer,
    viaVolunteer: !!volunteer,
    /** A room this tab had open before it reloaded. */
    restoring: !!handoff,

    // Before the room: who would see what, and what the visitor chooses.
    config,
    selectedLookup,
    afterIntroduction,
    restrictDirect,
    paid:
      config.service?.kind === "reserved" ||
      entry?.service?.kind === "reserved",
    /** A guest who only has to agree: no name, no options. */
    consentOnly:
      (invited || (!!volunteer && !!selectedLookup)) &&
      (!acknowledged || needsInvitationTap) &&
      !needsDirectConsent &&
      !confirmHostChange,
    name,
    setName,
    /** The host may pay for or reserve this room's first introduction. */
    choosesIntroduction:
      !offline &&
      !isGuest &&
      discovery === "blind" &&
      config.service?.kind !== "operators" &&
      config.service?.kind !== "custom",
    reservedIntroduction: config.service?.kind === "reserved",
    chooseService,
    setNotice,
    inviterOnly,
    setInviterOnly: (value: boolean) =>
      setConfig((previous) => ({ ...previous, inviterOnly: value })),
    addressLookup: networkHelp,
    addressLookupFixed: signedLookup?.policy.mode === "never",
    setAddressLookup: (value: boolean) =>
      setConfig((previous) => ({ ...previous, lookup: value })),
    needsDirectConsent,
    canBegin: !needsDirectConsent && !!lookup,
    lookupError: lookup?.error,
    begin: () => void begin(true),

    // While it opens, and when it does not.
    starting,
    step,
    notice,
    clearNotice,
    clearHostNotice,
    clearSendError,
    guestReply,
    expired,
    failure: startFailure,
    problem,
    /** The link admits more than one guest, so it can be opened again. */
    entryReusable: !!entry && reusableGroupEntry(entry),
    /** The same link can be tried again. */
    canRetry:
      retryable &&
      problem !== "relay-unreachable" &&
      problem !== "full" &&
      ((!!door && !!startFailure) ||
        (!!entry &&
          !expired &&
          (reusableGroupEntry(entry) ||
            (!!problem && !expiredGroupEntry(entry))))),

    // In the room.
    active,
    own,
    isHost,
    members: (snapshot?.members ?? []).map((member) => ({
      id: member.identity,
      name: readableLabel(member.identity, snapshot),
      you: member.identity === own?.identity,
      host: member.identity === coordinator,
    })),
    epoch: snapshot?.epoch ?? 0,
    successor:
      snapshot?.standbyReady && snapshot.standby
        ? readableLabel(snapshot.standby, snapshot)
        : undefined,
    ownName: own ? readableLabel(own.identity, snapshot) : "",
    /** Members a message would reach now. */
    reachable: snapshot?.reachable.length ?? 0,
    canRestore,
    /** The room is choosing who hosts next. */
    electing: !!snapshot && (snapshot.phase === "electing" || !coordinator),
    /** The member hosting moved to, when it just did. */
    newHost:
      coordinator && handoffHost === coordinator
        ? readableLabel(coordinator, snapshot)
        : undefined,
    /** Every link to the room is down. */
    everyoneGone,
    /** The room has agreed on who hosts next: that member can let this tab
     * back in. */
    handoffReady: !!snapshot?.standbyReady,
    reusableRoom: !!snapshot?.reusableInvitation,
    retryLinks: () => session.current?.retryLinks(),
    resumedBytes,
    cancelResume: () => resumingFile.current?.abort(),

    roomAddress,

    // Inviting.
    shareUrl,
    invitation,
    reusableLink,
    /** The host can make a link or an invitation now. */
    canInvite:
      canIssueInvitation &&
      !pending &&
      !invitation &&
      !openTicket &&
      !busy &&
      !!snapshot?.canInvite &&
      isHost,
    canIssueCode:
      isHost &&
      !offline &&
      !pending &&
      !busy &&
      !!snapshot?.canInvite &&
      (!currentTicket || !!snapshot.reusableInvitation) &&
      (!invitation || reusableLink),
    inviteByHand: () => void invite(true),
    linkInvitations: discovery === "blind",
    /** A link this tab no longer holds is still open to its guest. */
    openTicket: openTicket && isHost && !invitation && !busy,
    busy,
    invite: () => void invite(),
    cancelInvitation: () => void cancel(),
    closeInvitations:
      isHost &&
      (pending || invitation || currentTicket || snapshot?.door?.state === "on")
        ? () => void closeInvitations()
        : undefined,
    closingInvitations,
    invitationReport,
    pending,
    staleInvite,
    canReinvite: staleInvite && !!snapshot?.canInvite,
    admitting,
    admit,

    // The conversation.
    messages: visibleMessages as readonly RoomMessage[],
    messageTotal: messageCount,
    showMessage: (id: number) =>
      setOlderStart(id > newestStart ? null : id - 1),
    history:
      messageCount > GROUP_HISTORY_LIMIT
        ? {
            start,
            end,
            total: messageCount,
            earlier:
              start > 0
                ? () => setOlderStart(Math.max(0, start - GROUP_HISTORY_LIMIT))
                : undefined,
            newer:
              start + GROUP_HISTORY_LIMIT < newestStart
                ? () => setOlderStart(start + GROUP_HISTORY_LIMIT)
                : undefined,
            latest: olderStart !== null ? () => setOlderStart(null) : undefined,
          }
        : undefined,
    fileWaiting: (snapshot?.fileWaiting ?? []).map((member) =>
      readableLabel(member, snapshot),
    ),
    receiving: Object.values(receiving),
    sending,
    failedFiles,
    dismissFile,
    retryFile: (item: FailedFile) => void sendFiles([item.file], item),
    fileAudience: failedFiles.length
      ? fileAudience(snapshot ?? undefined)
      : undefined,
    cancelSending: () => outgoing.current?.abort(),
    sendError,
    draft,
    canSend,
    canQueueText,
    sendText,
    sendFiles: (files: FileList) => void sendFiles(Array.from(files)),

    leave,
    leaving,
    unconfirmed: unconfirmed && active,
  };
}

export type PeerRoomSession = ReturnType<typeof usePeerRoomSession>;
