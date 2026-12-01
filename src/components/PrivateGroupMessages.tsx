import { useEffect, useRef, useState, type FormEvent } from "react";
import { VOLUNTEER_MAX_TEXT_BYTES } from "../lib/volunteerLimits";
import type { GroupChatMessage } from "../lib/privateGroupChatHistory";

export const GROUP_HISTORY_LIMIT = 100;

type HistoryControls = {
  start: number;
  end: number;
  total: number;
  earlier?: () => void;
  newer?: () => void;
  latest?: () => void;
};

export default function PrivateGroupMessages({
  messages,
  send,
  canSend = true,
  maxBytes = VOLUNTEER_MAX_TEXT_BYTES,
  history,
}: {
  messages: readonly GroupChatMessage[];
  send: (text: string) => Promise<void>;
  canSend?: boolean;
  maxBytes?: number;
  history?: HistoryControls;
}) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const list = useRef<HTMLUListElement>(null);
  const followLatest = useRef(true);
  const browsing = Boolean(history?.latest);
  useEffect(() => {
    if (!list.current) return;
    if (browsing) list.current.scrollTop = 0;
    else if (followLatest.current)
      list.current.scrollTop = list.current.scrollHeight;
  }, [messages, browsing]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const message = draft.trim();
    if (busy || !canSend || !message) return;
    if (new TextEncoder().encode(message).length > maxBytes) {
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
      {history && (
        <nav
          aria-label='Message history'
          className='flex flex-wrap items-center gap-x-4 gap-y-1'
        >
          {history.earlier && (
            <button
              className='vol-secondary'
              type='button'
              onClick={history.earlier}
            >
              Show earlier messages
            </button>
          )}
          <span className='vol-note'>
            {history.start + 1}–{history.end} of {history.total}
          </span>
          {history.newer && (
            <button
              className='vol-secondary'
              type='button'
              onClick={history.newer}
            >
              Show newer messages
            </button>
          )}
          {history.latest && (
            <button
              className='vol-secondary'
              type='button'
              onClick={() => {
                followLatest.current = true;
                history.latest?.();
              }}
            >
              Latest messages
            </button>
          )}
        </nav>
      )}
      <ul
        className='vol-messages'
        ref={list}
        aria-label='Group messages'
        aria-live={browsing ? "off" : "polite"}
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
            maxLength={maxBytes}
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
