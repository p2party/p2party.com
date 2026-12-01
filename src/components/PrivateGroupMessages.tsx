import { useEffect, useRef, useState, type FormEvent } from "react";
import { VOLUNTEER_MAX_TEXT_BYTES } from "../lib/volunteerLimits";

export const GROUP_HISTORY_LIMIT = 100;

type MessageRow = { id: number; sender: string; mine: boolean; text: string };

export default function PrivateGroupMessages({
  messages,
  send,
  canSend = true,
}: {
  messages: readonly MessageRow[];
  send: (text: string) => Promise<void>;
  canSend?: boolean;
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
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const message = draft.trim();
    if (busy || !canSend || !message) return;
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
    <section aria-label='Group conversation'>
      <ul
        className='vol-messages'
        ref={list}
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
              {message.sender}
              {message.mine ? " · You" : ""}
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
            disabled={!canSend}
            onChange={(e) => setDraft(e.target.value)}
          />
        </label>
        <button
          className='ex-button'
          type='submit'
          disabled={!canSend || busy || !draft.trim()}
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
  );
}
