import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { RoomAgreement } from "./alerts/ServerNotice";
import {
  checkGroupInviteTime,
  groupContactText,
  groupReplyText,
  guestSeats,
  newPrivateGroupDates,
  otherGuest,
  privateGroupName,
  readGroupContact,
  seatLabel,
  type GroupContact,
  type GroupInvite,
} from "../lib/privateGroupInvite";
import {
  requiresDirectConsent,
  roomConfiguration,
} from "../lib/roomConnection";
import { useRoomLookup } from "../hooks/useRoomLookup";
import { confirmRoomLookup } from "../lib/roomLookup";
import type {
  createPrivateGroup,
  PrivateGroupGuestSeat,
  PrivateGroupSeat,
  PrivateGroupTopology,
} from "../lib/privateGroupTransport";
import {
  CopyPrivateCode,
  NetworkChoice,
  PastePrivateCode,
} from "./VolunteerControls";
import PrivateGroupConversation, {
  type GroupMessage,
} from "./PrivateGroupConversation";
import { GROUP_HISTORY_LIMIT } from "./PrivateGroupMessages";

type Session = Awaited<ReturnType<typeof createPrivateGroup>>;
type Phase =
  | "review"
  | "starting"
  | "contacts"
  | "answering"
  | "replies"
  | "connecting"
  | "connected"
  | "ended";
type ContactList = Partial<Record<PrivateGroupSeat, GroupContact>>;

export default function PrivateGroupSession({
  offer,
  offline = false,
  setActive,
}: {
  offer?: GroupInvite;
  offline?: boolean;
  setActive: (active: boolean) => void;
}) {
  const seat = offer?.seat ?? "host";
  const isHost = seat === "host";
  const [phase, setPhase] = useState<Phase>("review");
  const [name, setName] = useState("");
  const [stun, setStun] = useState(false);
  const config = useMemo(
    () => roomConfiguration("exchange", { lookup: stun && !offline }),
    [stun, offline],
  );
  const lookup = useRoomLookup(config);
  const [directGuests, setDirectGuests] = useState(false);
  const [topology, setTopology] = useState<PrivateGroupTopology>("hosted");
  const [needsDirect, setNeedsDirect] = useState(false);
  const [allowDirectOnce, setAllowDirectOnce] = useState(false);
  const [notice, setNotice] = useState("");
  const [contacts, setContacts] = useState<ContactList>({});
  const [reply, setReply] = useState("");
  const [messages, setMessages] = useState<GroupMessage[]>([]);
  const messageSequence = useRef(0);
  const [now, setNow] = useState(Date.now);
  const run = useRef(0);
  const session = useRef<Session | null>(null);
  const roster = useRef<ContactList>({});
  const starting = useRef(false);
  const connecting = useRef(false);
  const stop = useCallback(() => {
    run.current++;
    const handle = session.current;
    session.current = null;
    handle?.close();
    roster.current = {};
  }, []);
  useEffect(() => {
    const leave = () => {
      stop();
      setPhase("ended");
      setNotice("You left this room.");
      setActive(false);
    };
    window.addEventListener("pagehide", leave);
    return () => {
      window.removeEventListener("pagehide", leave);
      stop();
    };
  }, [stop, setActive]);
  useEffect(() => {
    if (!offer || phase !== "review") return;
    const next = now < offer.issuedAt ? offer.issuedAt : offer.expiresAt;
    const wait = next - now;
    if (wait <= 0) return;
    const timer = setTimeout(
      () => setNow(Date.now()),
      Math.min(wait, 2147483647),
    );
    return () => clearTimeout(timer);
  }, [offer, phase, now]);
  const finish = (generation: number, message: string) => {
    if (run.current !== generation) return;
    stop();
    setPhase("ended");
    setNotice(message);
    setActive(false);
    setReply("");
    setContacts({});
  };
  const append = (message: Omit<GroupMessage, "id">) => {
    const row = { ...message, id: ++messageSequence.current };
    setMessages((prev) => [...prev.slice(1 - GROUP_HISTORY_LIMIT), row]);
  };
  const connect = async (group: Session, generation: number) => {
    if (connecting.current || run.current !== generation) return;
    connecting.current = true;
    if (isHost) setPhase("connecting");
    try {
      await group.connect();
      if (run.current !== generation) return;
      setPhase("connected");
      setReply("");
      setNotice("");
    } catch {
      finish(
        generation,
        "The three browsers could not verify the group. Check everyone’s contact codes and use fresh invitations.",
      );
    }
  };
  const begin = async () => {
    if (!lookup || lookup.error) return;
    if (starting.current || phase !== "review") return;
    if (!offline && !allowDirectOnce && requiresDirectConsent()) {
      setNeedsDirect(true);
      setNotice(
        "Your room settings require a relay. To join, allow a direct connection for this group.",
      );
      return;
    }
    let displayName;
    try {
      displayName = privateGroupName(name, seat);
      if (offer) checkGroupInviteTime(offer);
    } catch (error) {
      setNotice(
        error instanceof Error
          ? error.message
          : "Check the invitation and display name.",
      );
      return;
    }
    starting.current = true;
    const generation = ++run.current;
    setPhase("starting");
    setNotice("");
    setActive(true);
    try {
      const { createPrivateGroup, newPrivateGroupId } =
        await import("../lib/privateGroupTransport");
      if (run.current !== generation) return;
      const { expiresAt } = offer ?? newPrivateGroupDates();
      const selected = lookup.selected;
      const urls: string[] = [];
      if (selected) {
        try {
          await confirmRoomLookup(selected, AbortSignal.timeout(6000));
          urls.push(selected.url);
        } catch {
          setNotice(
            "Couldn’t check the address lookup. Trying without it; some networks may not connect.",
          );
        }
      }
      if (run.current !== generation) return;
      let joined = false;
      const group = await createPrivateGroup({
        groupId: offer?.host.card.groupId ?? newPrivateGroupId(),
        seat,
        expiresAt,
        useStun: urls.length > 0,
        lookupUrls: urls,
        directGuests: !isHost && directGuests,
        onTopology: (value) => {
          if (run.current === generation) setTopology(value);
        },
        onMessage: ({ from, text }) => {
          if (run.current === generation) append({ from, text });
        },
        onStatus: (status) => {
          if (run.current !== generation) return;
          if (status === "connected") joined = true;
          if (status === "guest-pair") {
            setTopology("guest-pair");
            setPhase("connected");
            return;
          }
          if (status === "expired")
            finish(
              generation,
              "Setup time expired. Ask the host for fresh invitations.",
            );
          if (status === "closed")
            finish(
              generation,
              "A connection closed. To meet again, start a new room and send new invitations.",
            );
        },
        onError: (reason) => {
          if (joined) {
            finish(
              generation,
              "The room’s connection ended. To meet again, start a new room and send new invitations.",
            );
            return;
          }
          const network =
            /offer|answer|link did not open|connection|data channel|disconnected|could not gather/i.test(
              reason,
            );
          const next = stun
            ? "Try another network that permits direct WebRTC connections."
            : "If you’re on different networks, start again with the address lookup turned on for each device.";
          finish(
            generation,
            network
              ? "The browsers could not keep a direct connection. " + next
              : "The browsers could not verify the group. Exchange fresh invitations and check each contact code directly with its owner.",
          );
        },
      });
      if (run.current !== generation) {
        group.close();
        return;
      }
      session.current = group;
      const own = { card: group.contact, name: displayName };
      const known = offer ? { host: offer.host, [seat]: own } : { host: own };
      roster.current = known;
      setContacts(known);
      setPhase("contacts");
    } catch {
      finish(
        generation,
        "Your browser could not prepare the encrypted group. Start again with fresh invitations in a browser with WebRTC support.",
      );
    }
  };
  const verifyContact = async (
    target: PrivateGroupGuestSeat,
    value: string,
  ) => {
    const group = session.current;
    const generation = run.current;
    if (!group || roster.current[target]) throw Error();
    const contact = readGroupContact(value, group.contact.groupId, target);
    if (
      Object.values(roster.current).some(
        (item) =>
          item?.card.identity === contact.card.identity ||
          item?.card.fingerprint === contact.card.fingerprint,
      )
    )
      throw Error();
    const next = { ...roster.current, [target]: contact };
    roster.current = next;
    setContacts(next);
    if (!next.host || !next.guest1 || !next.guest2) return;
    try {
      group.pinRoster([next.host.card, next.guest1.card, next.guest2.card]);
      if (offer) {
        setPhase("answering");
        const answer = await group.answerOffer(offer.description);
        if (run.current !== generation) return;
        setReply(groupReplyText(offer, group.contact, answer));
      }
      setPhase("replies");
      if (offer) void connect(group, generation);
    } catch {
      finish(
        generation,
        "The group could not verify these contacts. Get fresh invitations and exchange contact codes directly with their owners.",
      );
      throw Error();
    }
  };
  const expectedGuests = offer ? [otherGuest(offer.seat)] : guestSeats;
  const available = !offer || (now >= offer.issuedAt && now < offer.expiresAt);
  const own = contacts[seat];
  return (
    <section className='vol-card'>
      {phase === "review" && (
        <>
          <h3>Join a three-person room</h3>
          <p>
            You, the host and one other guest can read the room’s messages.
            Members you connect to directly see your IP.
          </p>
          <p className='vol-note'>
            From {offer!.host.name}, for {seatLabel(seat).toLowerCase()}, valid
            until {new Date(offer!.expiresAt).toLocaleTimeString()}.
          </p>
          {available ? (
            <>
              <label className='vol-field'>
                Your display name{" "}
                <input
                  className='border border-current px-2 py-1 font-normal'
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={seatLabel(seat)}
                  maxLength={64}
                  autoComplete='off'
                />
              </label>
              {
                <div>
                  <label className='vol-check'>
                    <input
                      type='checkbox'
                      checked={directGuests}
                      onChange={(e) => setDirectGuests(e.target.checked)}
                    />
                    Allow a direct connection to the other guest
                  </label>
                  <p className='vol-note'>
                    If you both allow it, you share connection addresses and can
                    keep chatting after the host leaves once the direct link
                    opens. Otherwise, your messages go through the host.
                  </p>
                </div>
              }
              <NetworkChoice
                enabled={stun}
                change={setStun}
                selected={lookup?.selected ?? null}
              />
              {needsDirect && (
                <label className='vol-check'>
                  <input
                    type='checkbox'
                    checked={allowDirectOnce}
                    onChange={(e) => {
                      setAllowDirectOnce(e.target.checked);
                      setNotice("");
                    }}
                  />
                  Allow direct connections for this group only
                </label>
              )}
              <RoomAgreement action='Join room' offline={offline} />
              <button
                type='button'
                className='ex-button'
                onClick={() => void begin()}
              >
                Join room
              </button>
            </>
          ) : (
            <p role='status'>
              {now < offer!.issuedAt
                ? "This invitation is dated in the future. Check your device clock."
                : "This invitation has expired. Ask the host for a new one."}
            </p>
          )}
        </>
      )}
      {phase === "starting" && (
        <p role='status'>Preparing fresh group contacts…</p>
      )}
      {phase === "answering" && (
        <p role='status'>Preparing your private reply to the host…</p>
      )}
      {phase === "contacts" && (
        <>
          {own && (
            <>
              <h3>Exchange contact codes</h3>
              <p>
                Send your code separately to the host and the other guest using
                conversations you trust. Get the other guest’s code directly
                from them. Your host’s contact came in the original invitation.
              </p>
              <CopyPrivateCode
                value={groupContactText(own)}
                label='Copy my contact'
              />
            </>
          )}
          {expectedGuests.map((guest) =>
            contacts[guest] ? (
              <p className='vol-note' key={guest}>
                {seatLabel(guest)} contact checked.
              </p>
            ) : (
              <PastePrivateCode
                key={guest}
                label={seatLabel(guest) + " contact code"}
                action={"Verify " + seatLabel(guest).toLowerCase()}
                problem={
                  "Use the contact code " +
                  seatLabel(guest) +
                  " shared with you for this group."
                }
                accept={(value) => verifyContact(guest, value)}
              />
            ),
          )}
        </>
      )}
      {phase === "replies" && (
        <>
          <h3>Send your reply to the host</h3>
          <p>
            Send this code privately to the host. Keep this dialog open while
            the host accepts both replies and everyone verifies the room.
          </p>
          <CopyPrivateCode value={reply} label='Copy reply to host' />
          {own && (
            <details className='vol-options'>
              <summary>Need your contact code again?</summary>
              <CopyPrivateCode
                value={groupContactText(own)}
                label='Copy my contact'
              />
            </details>
          )}
        </>
      )}
      {phase === "connecting" && (
        <p role='status'>Verifying both guests and opening the group…</p>
      )}
      {phase === "connected" && (
        <PrivateGroupConversation
          seat={seat}
          topology={topology}
          contacts={contacts}
          messages={messages}
          send={async (text) => {
            const group = session.current;
            if (!group) throw Error();
            await group.send(text);
            if (session.current === group) append({ from: seat, text });
          }}
        />
      )}
      {notice && (
        <p className='vol-feedback' role='status'>
          {notice}
        </p>
      )}
      {phase !== "review" && phase !== "ended" && (
        <p className='vol-note'>
          {phase === "connected" && (
            <>This tab keeps the latest {GROUP_HISTORY_LIMIT} messages. </>
          )}
          Closing this dialog leaves the room.
        </p>
      )}
    </section>
  );
}
