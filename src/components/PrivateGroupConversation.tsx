import { useEffect, useRef, useState, type FormEvent } from "react";
import { seatLabel, type GroupContact } from "../lib/privateGroupInvite";
import type {
  PrivateGroupSeat,
  PrivateGroupMessage,
  PrivateGroupTopology,
} from "../lib/privateGroupTransport";
import { VOLUNTEER_MAX_TEXT_BYTES } from "../lib/volunteerLimits";

export type GroupMessage = PrivateGroupMessage & { id: number };
export const GROUP_HISTORY_LIMIT = 100;

export default function PrivateGroupConversation({
  seat,
  topology,
  contacts,
  messages,
  send,
}: {
  seat: PrivateGroupSeat;
  topology: PrivateGroupTopology;
  contacts: Partial<Record<PrivateGroupSeat, GroupContact>>;
  messages: GroupMessage[];
  send: (text: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const list = useRef<HTMLUListElement>(null);
  const followLatest = useRef(true);
  useEffect(() => {
    if (list.current && followLatest.current)
      list.current.scrollTop = list.current.scrollHeight;
  }, [messages]);
  const named = (who: PrivateGroupSeat) => {
    const role = seatLabel(who),
      alias = contacts[who]?.name || role;
    return alias === role ? role : alias + " (" + role + ")";
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const message = draft.trim();
    if (busy || !message) return;
    if (new TextEncoder().encode(message).length > VOLUNTEER_MAX_TEXT_BYTES) {
      setError("This message is too long. Split it into shorter messages.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await send(message);
      setDraft((current) => (current === draft ? "" : current));
    } catch {
      setError("Delivery could not be confirmed. Check the group connection.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <h3>
        {topology === "guest-pair"
          ? "The two guests are still connected"
          : "All three people are connected"}
      </h3>
      <p className='vol-note'>
        {topology === "guest-pair" ? (
          <>
            {named("host")} left. Messages now go only to {named("guest1")} and{" "}
            {named("guest2")}.
          </>
        ) : (
          <>
            {named("host")}, {named("guest1")} and {named("guest2")}. You’re{" "}
            {named(seat)}.
          </>
        )}
      </p>
      {topology !== "guest-pair" && (
        <p className='vol-note' role='status'>
          {topology === "direct"
            ? "Guests are connected directly."
            : "Guest messages pass through the host."}
        </p>
      )}
      <section aria-label='Group conversation'>
        <ul
          ref={list}
          className='vol-messages'
          aria-label='Group messages'
          aria-live='polite'
          onScroll={(event) => {
            const node = event.currentTarget;
            followLatest.current =
              node.scrollHeight - node.clientHeight - node.scrollTop < 24;
          }}
        >
          {messages.map((message) => (
            <li key={message.id}>
              <strong>
                {named(message.from)}
                {message.from === seat ? " · You" : ""}
              </strong>{" "}
              {message.text}
            </li>
          ))}
        </ul>
        <form className='vol-compose' onSubmit={submit}>
          <label className='vol-field'>
            Message
            <textarea
              rows={2}
              value={draft}
              maxLength={VOLUNTEER_MAX_TEXT_BYTES}
              onChange={(e) => setDraft(e.target.value)}
            />
          </label>
          <button
            className='ex-button'
            type='submit'
            disabled={busy || !draft.trim()}
          >
            Send
          </button>
        </form>
        {error && (
          <p className='vol-error' role='alert'>
            {error}
          </p>
        )}
      </section>
    </>
  );
}
