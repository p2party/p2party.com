import { recoverSpokenInvite } from "../../protocol/namedRoom";
import { useId, useState, type FormEvent } from "react";
import {
  namedRoomInvitation,
  namedRoomLink,
  namedRoomPath,
} from "../../lib/namedRoomLink";
import { InviteQr } from "./InviteQr";
import { Button } from "../button";
import { Link } from "../link";
import { AlertTitle } from "../alert";
import { getSpokenInvite } from "../../protocol/roomAccess";
import { sharedRoomName } from "../../protocol/roomUiKeys";
import type { SpokenInvite } from "../../protocol/namedRoom";

export function NamedRoomInvitation({
  room,
  inDialog = false,
}: {
  room: string;
  inDialog?: boolean;
}) {
  const [revealed, setRevealed] = useState<SpokenInvite>();
  const invite = getSpokenInvite(room) ?? revealed;
  const canonical = invite?.name ?? sharedRoomName(room) ?? "";
  const name = canonical.replace("-", " ");
  const url = namedRoomLink(canonical);
  const [showQr, setShowQr] = useState(false);
  const [copied, setCopied] = useState("");
  const [entering, setEntering] = useState(false);
  const [words, setWords] = useState("");
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const inputId = useId();
  const reveal = async (event: FormEvent) => {
    event.preventDefault();
    if (checking) return;
    setChecking(true);
    setError("");
    try {
      setRevealed(await recoverSpokenInvite(room, canonical, words));
      setWords("");
      setEntering(false);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not check the PIN.",
      );
    } finally {
      setChecking(false);
    }
  };
  const copy = async () => {
    if (!invite) return;
    try {
      await navigator.clipboard.writeText(namedRoomInvitation(invite));
      setCopied("Invitation copied.");
    } catch {
      setCopied("Select and copy the room name, PIN and check word below.");
    }
  };
  const Heading = inDialog ? AlertTitle : "h2";
  return (
    <section aria-label='Room invitation' className='named-invitation'>
      <div className='invite-heading'>
        <Heading>Invite someone</Heading>
        <div className='flex flex-wrap gap-2'>
          {invite && (
            <Button color='orange' onClick={copy}>
              Copy invite
            </Button>
          )}
          <Button
            outline
            aria-expanded={showQr}
            onClick={() => setShowQr(!showQr)}
          >
            {showQr ? "Hide QR code" : "Show QR code"}
          </Button>
        </div>
      </div>
      {invite && (
        <p className='invite-instructions'>
          Send the whole invitation privately. Your guest can paste it to join.
        </p>
      )}
      <dl className='invite-credentials'>
        <div>
          <dt>Room name</dt>
          <dd data-room-invite-name>{name}</dd>
        </div>
        {invite && (
          <div>
            <dt>Four-word PIN</dt>
            <dd>
              <span data-room-invite-pin>{invite.words}</span>
              <span className='block text-sm font-normal'>
                Check word{" "}
                <strong data-room-check-word>{invite.checkWord}</strong>
              </span>
            </dd>
          </div>
        )}
      </dl>
      {!invite &&
        (entering ? (
          <form className='invite-reveal' onSubmit={reveal}>
            <label htmlFor={inputId}>Your four PIN words</label>
            <input
              id={inputId}
              type='password'
              value={words}
              onChange={(event) => setWords(event.target.value)}
              spellCheck={false}
              autoComplete='off'
              maxLength={150}
              required
            />
            <Button type='submit' color='orange' disabled={checking}>
              {checking ? "Checking…" : "Show invite"}
            </Button>
            {error && <p role='alert'>{error}</p>}
          </form>
        ) : (
          <button
            type='button'
            className='invite-reveal-trigger'
            onClick={() => setEntering(true)}
          >
            Enter your PIN to copy the full invite
          </button>
        ))}
      {showQr && (
        <div className='invite-sharing-body'>
          <p>
            Scan to fill in the room name. Then enter the PIN and check word
            from the invitation.
          </p>
          <input
            aria-label='Room name link'
            readOnly
            value={url}
            onFocus={(e) => e.currentTarget.select()}
            className='my-2 block w-full border-2 px-2 py-1 font-mono text-sm'
          />
          <InviteQr url={url} label='QR code for the room name' />
        </div>
      )}
      {!inDialog && (
        <p className='invite-instructions'>
          Friend already waiting?{" "}
          <Link className='underline' href={namedRoomPath(canonical)}>
            Paste their full invitation
          </Link>{" "}
          to check the words.
        </p>
      )}
      <p role='status' className='invite-feedback'>
        {copied}
      </p>
    </section>
  );
}
