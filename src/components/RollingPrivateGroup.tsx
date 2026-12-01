import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { onRoomConnection, relayOnly } from "../lib/roomConnection";
import {
  ROLLING_MAX_MEMBERS,
  ROLLING_MAX_EPOCH,
  rollingDisplayName,
} from "../lib/rollingGroupRecords";
import {
  readRollingReply,
  rollingInviteLink,
  rollingReplyText,
} from "../lib/privateGroupInviteV2";
import type {
  createDynamicGroup,
  DynamicGroupContact,
  DynamicGroupInvite,
  DynamicGroupState,
} from "../lib/dynamicGroupTransport";
import {
  CopyPrivateCode,
  NetworkChoice,
  PastePrivateCode,
} from "./VolunteerControls";
import PrivateGroupMessages, {
  GROUP_HISTORY_LIMIT,
} from "./PrivateGroupMessages";

type Session = Awaited<ReturnType<typeof createDynamicGroup>>;
export type PrivateGroupLeaveRef = RefObject<(() => Promise<void>) | null>;
type Row = { id: number; name: string; sender: string; text: string };
const label = (member: DynamicGroupContact) =>
  member.name || "Member " + member.identity.slice(-8);
const clockTime = (time: number) => new Date(time).toLocaleTimeString();
function readableLabel(
  key: string,
  members: readonly DynamicGroupContact[],
): string {
  const member = members.find((m) => m.identity === key);
  if (!member) return "Member " + key.slice(-8);
  const name = label(member);
  return members.some((m) => m.identity !== key && label(m) === name)
    ? name + " · " + key.slice(-8)
    : name;
}

export default function RollingPrivateGroup({
  offer,
  namedRoom = false,
  offline = false,
  setActive,
  leaveAction,
  openHosted,
}: {
  offer?: DynamicGroupInvite;
  namedRoom?: boolean;
  offline?: boolean;
  setActive: (active: boolean) => void;
  leaveAction: PrivateGroupLeaveRef;
  openHosted?: () => void;
}) {
  const [name, setName] = useState("");
  const choiceId = useId();
  const [stun, setStun] = useState(false);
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
  const [snapshot, setSnapshot] = useState<DynamicGroupState | null>(null);
  const [pending, setPending] = useState<DynamicGroupInvite | null>(null);
  const [busy, setBusy] = useState(false);
  const [admitting, setAdmitting] = useState(false);
  const [guestReply, setGuestReply] = useState("");
  const [expired, setExpired] = useState(false);
  const [rows, setRows] = useState<Row[]>([]);
  const session = useRef<Session | null>(null);
  useImperativeHandle(
    leaveAction,
    () => async () => {
      await session.current?.leave();
    },
    [],
  );
  const version = useRef(0);
  const latest = useRef<DynamicGroupState | null>(null);
  const working = useRef(false);
  const sequence = useRef(0);
  const stop = useCallback(() => {
    version.current++;
    const handle = session.current;
    session.current = null;
    handle?.close();
    latest.current = null;
  }, []);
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
  const admitted = Boolean(
    own && snapshot?.members.some((member) => member.identity === own.identity),
  );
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
  const append = (sender: string, text: string) => {
    const row = {
      id: ++sequence.current,
      sender,
      text,
      name: readableLabel(sender, latest.current?.members ?? []),
    };
    setRows((old) => [...old.slice(1 - GROUP_HISTORY_LIMIT), row]);
  };
  const begin = async (allowDirect: boolean) => {
    if (working.current || session.current || stopped) return;
    if (!offline && relayOnly() && !allowDirectOnce) {
      setNotice(
        "Your named-room preference requires a relay. Allow a direct connection for this group to continue.",
      );
      return;
    }
    if (offer && Date.now() >= offer.expiresAt) {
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
        allowDirect,
        useStun: stun,
        ...(displayName ? { name: displayName } : {}),
        onState: (next) => {
          if (version.current !== token) return;
          latest.current = next;
          setSnapshot(next);
          if (next.phase === "closed") {
            setStopped(true);
            setActive(false);
            setPending(null);
            setGuestReply("");
          } else if (
            offer &&
            next.phase === "unavailable" &&
            !next.members.some(
              (m) => m.identity === session.current?.contact.identity,
            )
          ) {
            setActive(false);
            setGuestReply("");
          } else if (next.phase === "ready") setGuestReply("");
        },
        onMessage: ({ from, text }) => {
          if (version.current === token) append(from, text);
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
  const invite = async () => {
    const group = session.current,
      token = version.current;
    if (!group || working.current || !latest.current?.canInvite) return;
    working.current = true;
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
  const connectionLabel = (id: string) => {
    if (id === own?.identity) return "You";
    if (snapshot?.connected.includes(id)) return "Direct";
    if (snapshot?.relayed.includes(id)) return "Via coordinator";
    return "Waiting for connection";
  };
  const send = async (text: string) => {
    const group = session.current;
    if (!group || !own || !canSend) throw Error();
    await group.send(text);
    if (session.current === group) append(own.identity, text);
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
        <p>
          {offer
            ? "Your private reply goes back to the coordinator. You and the coordinator can see each other’s network addresses when you join."
            : "Invite people one at a time. Your browser introduces guests so they can connect directly. It forwards messages when a pair needs that path."}
        </p>
        {offer && (
          <p className='vol-note'>
            From {label(offer.coordinator)}. Expires at{" "}
            {clockTime(offer.expiresAt)} on your device. Reading this invitation
            stays in your browser.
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
            This invitation has expired. Ask the coordinator for a fresh one.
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
            <p className='vol-note'>
              {!offer &&
                "You and each guest you invite can see each other’s network addresses. "}
              All members can read the group conversation.
            </p>
            {prefersRelay && (
              <>
                <p className='vol-note'>
                  Your named-room preference is Relay only. This group needs a
                  direct coordinator connection.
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
            <NetworkChoice enabled={stun} change={setStun} />
            {offer ? (
              <>
                <div className='grid gap-1'>
                  <button
                    className='ex-button'
                    type='button'
                    disabled={needsRelayOverride}
                    aria-describedby={choiceId + "-direct"}
                    onClick={() => void begin(true)}
                  >
                    Join with direct connections
                  </button>
                  <p id={choiceId + "-direct"} className='vol-note'>
                    Members who also choose direct links can see your network
                    address. The coordinator forwards messages when a direct
                    path is unavailable. A connected majority can continue if
                    the coordinator leaves.
                  </p>
                </div>
                <div className='grid gap-1'>
                  <button
                    className='vol-secondary'
                    type='button'
                    disabled={needsRelayOverride}
                    aria-describedby={choiceId + "-coordinator"}
                    onClick={() => void begin(false)}
                  >
                    Join through coordinator only
                  </button>
                  <p id={choiceId + "-coordinator"} className='vol-note'>
                    Keep your address private from other guests. If the
                    coordinator leaves, your connection to the group ends.
                  </p>
                </div>
              </>
            ) : (
              <button
                className='ex-button'
                type='button'
                disabled={needsRelayOverride}
                onClick={() => void begin(true)}
              >
                Start group
              </button>
            )}
          </>
        )}
        {notice && (
          <p className='vol-error' role='alert'>
            {notice}
          </p>
        )}
        {!offer && openHosted && (
          <details className='vol-options'>
            <summary>Verify contacts separately (3 people)</summary>
            <p>
              Each person verifies the other two people’s public contacts
              through a trusted conversation. The host can carry messages
              between the guests.
            </p>
            <button
              className='vol-secondary'
              type='button'
              onClick={openHosted}
            >
              Start a three-person group
            </button>
          </details>
        )}
        {!offline && (
          <details className='vol-options'>
            <summary>Use a downloaded copy</summary>
            <p>
              Save the client and exchange private invitations without opening
              this website again.
            </p>
            <a
              className='blind-secondary'
              href='/downloads/private-group.html'
              download='p2party-private-group.html'
            >
              Download group client
            </a>
          </details>
        )}
      </section>
    );
  if (!joined && offer && (expired || snapshot?.phase === "unavailable"))
    return (
      <section className='vol-card'>
        <h3>{expired ? "Invitation expired" : "Admission interrupted"}</h3>
        <p role='status'>
          {expired
            ? "Ask the coordinator for a fresh invitation and open it to join."
            : "The connection closed before the group confirmed your membership. Ask the coordinator for a fresh invitation."}
        </p>
      </section>
    );
  if (!own || !joined)
    return (
      <section className='vol-card'>
        <h3>{guestReply ? "Reply to the coordinator" : "Joining the group"}</h3>
        {guestReply ? (
          <>
            <p>
              Send this reply privately to the person who invited you. Keep this
              dialog open while the group checks your identity and approves
              membership.
            </p>
            <CopyPrivateCode value={guestReply} label='Copy reply' />
          </>
        ) : (
          <p role='status'>
            {starting
              ? "Preparing your group connection…"
              : "Waiting for certified membership and verified connections…"}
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
      <p className='vol-note' role='status' aria-label='Group coordinator'>
        {coordinator ? (
          <>
            Coordinator: <strong>{readableLabel(coordinator, members)}</strong>
          </>
        ) : (
          "Choosing a coordinator…"
        )}
      </p>
      <ul aria-label='Group members' className='flex flex-wrap gap-x-4 gap-y-1'>
        {members.map((member) => (
          <li key={member.identity}>
            {readableLabel(member.identity, members)}
            {" · " + connectionLabel(member.identity)}
          </li>
        ))}
      </ul>
      {snapshot!.relayed.length > 0 && (
        <p className='vol-note' role='status' aria-label='Group connections'>
          The coordinator forwards messages marked “Via coordinator”. If that is
          your only path to someone, losing it interrupts delivery.
        </p>
      )}
      <details className='vol-options'>
        <summary>How membership changes</summary>
        <p className='vol-note'>
          A majority of the current members confirms each new member. If someone
          disconnects, members who saw them leave can confirm their departure
          and choose a new coordinator when needed. This client supports up to{" "}
          {ROLLING_MAX_MEMBERS} people.
        </p>
      </details>
      {snapshot!.phase === "electing" && (
        <p role='status'>
          The remaining members are choosing a new coordinator.
        </p>
      )}
      {snapshot!.phase === "unavailable" && (
        <>
          <p role='status'>
            {coordinator &&
            coordinator !== own.identity &&
            !snapshot!.connected.includes(coordinator)
              ? "The coordinator is unreachable. The remaining members need a working path between them to choose a replacement. If their only path is gone, start a fresh private group."
              : "Waiting for a working path to every member. If someone leaves, a connected majority can confirm their departure."}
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
      {snapshot!.phase === "ready" && members.length > 1 && !canSend && (
        <p role='status'>
          Membership is confirmed. Checking the remaining delivery paths…
        </p>
      )}
      {snapshot!.epoch === ROLLING_MAX_EPOCH && (
        <p role='status'>
          This group has reached its limit of {ROLLING_MAX_EPOCH} membership
          changes. Connected members can keep chatting. Start a fresh private
          group to change membership again.
        </p>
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
                Send this one-use link to the intended guest through a
                conversation you trust. It expires at{" "}
                {clockTime(pending.expiresAt)}. Paste that same person’s reply
                below.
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
              Authenticating the guest and collecting automatic membership
              votes…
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
      {members.length > 1 && (
        <PrivateGroupMessages
          messages={rows.map((row) => ({
            id: row.id,
            sender: row.name,
            mine: row.sender === own.identity,
            text: row.text,
          }))}
          send={send}
          canSend={canSend}
        />
      )}
      {notice && (
        <p role='status' className='vol-feedback'>
          {notice}
        </p>
      )}
      <p className='vol-note'>
        Closing this dialog leaves the group. Messages stay in this tab.
      </p>
    </section>
  );
}
