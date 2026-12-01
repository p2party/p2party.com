import {
  memo,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { onRoomConnection, relayOnly } from "../lib/roomConnection";
import { displayFileName } from "../lib/roomAttachment";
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
  const { members, coordinator } = state;
  return (
    <>
      <p className='vol-note' role='status' aria-label='Group coordinator'>
        {coordinator ? (
          <>
            Invitations managed by{" "}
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
  namedRoom = false,
  offline = false,
  setActive,
  leaveAction,
}: {
  offer?: DynamicGroupInvite;
  namedRoom?: boolean;
  offline?: boolean;
  setActive: (active: boolean) => void;
  leaveAction: PrivateGroupLeaveRef;
}) {
  const [name, setName] = useState("");
  const choiceId = useId();
  const [networkHelp, setNetworkHelp] = useState(!offline);
  const [inviterOnly, setInviterOnly] = useState(false);
  const [allowDirectOnce, setAllowDirectOnce] = useState(false);
  const prefersRelay = useSyncExternalStore(
    onRoomConnection,
    () => !offline && relayOnly(),
    () => false,
  );
  const [starting, setStarting] = useState(false);
  const [stopped, setStopped] = useState(false);
  const [notice, setNotice] = useState("");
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
  const stop = useCallback(() => {
    version.current++;
    const handle = session.current;
    session.current = null;
    handle?.close();
    latest.current = null;
    clearHistory();
  }, [clearHistory]);
  useEffect(() => {
    const leave = () => {
      stop();
      setStopped(true);
      setActive(false);
      setGuestReply("");
      setPending(null);
    };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      stop();
    };
  }, [stop, setActive]);
  const admitted = Boolean(own && snapshot?.names.has(own.identity));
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
  ) => {
    setMessageCount(
      log.append({
        sender: readableLabel(sender, latest.current),
        mine: sender === session.current?.contact.identity,
        text,
        attachment,
      }),
    );
  };
  const begin = async () => {
    if (working.current || session.current || stopped) return;
    if (!offline && relayOnly() && !allowDirectOnce) {
      setNotice(
        "Your named-room preference requires a relay. Allow a direct connection for this group to continue.",
      );
      return;
    }
    if (offer && rollingInviteExpired(offer)) {
      setExpired(true);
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
    setNotice("");
    setActive(true);
    const token = ++version.current;
    try {
      const { createDynamicGroup, newDynamicGroupId } =
        await import("../lib/dynamicGroupTransport");
      if (version.current !== token) return;
      const group = await createDynamicGroup({
        groupId: offer?.groupId ?? newDynamicGroupId(),
        founder: !offer,
        allowDirect: !offer || !inviterOnly,
        useStun: networkHelp ? "auto" : false,
        ...(displayName ? { name: displayName } : {}),
        onState: (next) => {
          if (version.current !== token) return;
          const previous = latest.current;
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
        onFile: (from, progress) => {
          if (version.current !== token) return;
          const file = progress?.file;
          if (file) append(from, "", { file, mimeType: progress.mimeType });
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
        },
        onError: () => {
          if (version.current === token)
            setNotice(
              "A direct connection or membership update could not be completed. Check the current group status.",
            );
        },
      });
      if (version.current !== token) {
        group.close();
        return;
      }
      session.current = group;
      setOwn(group.contact);
      if (offer) {
        const answer = await group.answerInvite(offer, offer.coordinator);
        if (version.current === token)
          setGuestReply(rollingReplyText(answer, offer));
      } else {
        await prepareInvite(group, token);
      }
    } catch {
      if (version.current === token) {
        stop();
        setStopped(true);
        setActive(false);
        setNotice(
          "The group could not be opened. Check the invitation and direct network access, and start again.",
        );
      }
    } finally {
      if (version.current === token) {
        working.current = false;
        setStarting(false);
      }
    }
  };
  const prepareInvite = async (group: Session, token: number) => {
    setPending(null);
    setExpired(false);
    setBusy(true);
    setNotice("");
    try {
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
    try {
      await group.cancelInvite();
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
  const canSend = admitted && snapshot?.canSend === true;
  const joined = Boolean(
    admitted &&
    snapshot &&
    !["waiting", "joining", "closed"].includes(snapshot.phase),
  );
  const staleInvite = !admitting && (expired || snapshot?.canInvite);
  const needsRelayOverride = prefersRelay && !allowDirectOnce;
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
        <h3>Group closed</h3>
        <p role='status'>{notice || "You have left this private group."}</p>
      </section>
    );
  if (!own && !starting)
    return (
      <section className='vol-card'>
        <h3>{offer ? "Join a private group" : "Start a private group"}</h3>
        {offer ? (
          <p>
            <strong>{label(offer.coordinator)}</strong> invited you to chat.
            Choose Join group, then send your reply back in the conversation
            where you got this link. The invitation expires at{" "}
            {clockTime(offer.expiresAt)}.
          </p>
        ) : (
          <p>
            Send a link to one person at a time. They’ll send you a reply to
            paste here. Keep this tab open while you chat.
          </p>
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
              {offer && inviterOnly
                ? "Only the person who invited you can see your network address within this group."
                : "The people your browser connects to can see your network address."}{" "}
              {networkHelp
                ? "If needed, p2party helps your browser find its internet address."
                : "Your browser will use the addresses it can find on this device."}
            </p>
            <details className='vol-options'>
              <summary>Privacy settings</summary>
              {offer && (
                <label className='vol-check'>
                  <input
                    type='checkbox'
                    checked={inviterOnly}
                    onChange={(e) => setInviterOnly(e.target.checked)}
                  />
                  Share my network address only with the person who invited me
                </label>
              )}
              {offer && inviterOnly && (
                <p className='vol-note'>
                  If you lose that connection, you may need a fresh invitation.
                </p>
              )}
              <label className='vol-check'>
                <input
                  type='checkbox'
                  checked={networkHelp}
                  onChange={(e) => setNetworkHelp(e.target.checked)}
                />
                Allow an internet address lookup if needed
              </label>
              <p className='vol-note'>
                The address service sees your internet address and the time of
                the request. The lookup carries no invitation or member list.
              </p>
            </details>
            {prefersRelay && (
              <>
                <p className='vol-note'>
                  Your named-room preference is Relay only. This group needs
                  your browser to share its network address.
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
              disabled={needsRelayOverride}
              aria-describedby={choiceId}
              onClick={() => void begin()}
            >
              {offer ? "Join group" : "Start group"}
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
  if (!own || !joined)
    return (
      <section className='vol-card'>
        <h3>
          {guestReply
            ? "Send your reply"
            : offer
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
            {starting
              ? "Preparing your group connection…"
              : "Waiting for the group to confirm you’ve joined…"}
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
      <GroupRoster state={snapshot!} ownId={own.identity} />
      {snapshot!.phase === "electing" && (
        <p role='status'>
          The group is choosing who will manage invitations next.
        </p>
      )}
      {snapshot!.phase === "unavailable" && (
        <>
          <p role='status'>
            {!snapshot!.reachable.length && !snapshot!.standbyReady
              ? "You’ve lost your only connection to the group. If no one reconnects, ask another member for a fresh invitation."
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
      {!pending && busy && <p role='status'>Preparing invitation…</p>}
      {!pending &&
        !busy &&
        snapshot!.canInvite &&
        coordinator === own.identity && (
          <button
            className='ex-button'
            type='button'
            disabled={busy}
            onClick={() => void invite()}
          >
            Invite someone
          </button>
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
        Leaving the group or refreshing this tab clears your copy of the chat.
      </p>
    </section>
  );
}
