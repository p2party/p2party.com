import { useEffect, useId, useState, type FormEvent } from "react";
import { namedRoomLink } from "../../lib/namedRoomLink";
import { drawInviteQr, INVITE_QR_PIXELS } from "../../lib/inviteQr";
import { Button } from "../button";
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
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const [showQr, setShowQr] = useState(false);
  useEffect(() => {
    if (!canvas || !showQr) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let active = true;
    void drawInviteQr(canvas, ctx, url, () => active).catch(() => {});
    return () => {
      active = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [canvas, showQr, url]);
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
      const { recoverSpokenInvite } = await import("../../protocol/namedRoom");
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
      await navigator.clipboard.writeText(
        "Join me at https://p2party.com/rooms/\nRoom: " +
          name +
          "\nPIN: " +
          invite.words,
      );
      setCopied("Name and PIN copied.");
    } catch {
      setCopied("Select the name and four words to copy them.");
    }
  };
  const Heading = inDialog ? AlertTitle : "h2";
  return (
    <section aria-label='Room invitation' className='named-invitation'>
      <div className='invite-heading'>
        <Heading>Invite someone</Heading>
        {invite && (
          <Button color='orange' onClick={copy}>
            Copy invite
          </Button>
        )}
      </div>
      {invite && (
        <p className='invite-instructions'>
          Share these words privately. Your guest enters them at p2party.com.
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
            <dd data-room-invite-pin>{invite.words}</dd>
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
      <details
        className='invite-sharing'
        onToggle={(e) => setShowQr(e.currentTarget.open)}
      >
        <summary>More sharing options</summary>
        <div className='invite-sharing-body'>
          {invite && (
            <p>
              Reading the PIN aloud? Add{" "}
              <strong data-room-check-word>{invite.checkWord}</strong> as an
              optional fifth word to catch a mistake.
            </p>
          )}
          <p>
            The link and QR code share the room name. Send the PIN privately.
          </p>
          <input
            aria-label='Room name link'
            readOnly
            value={url}
            onFocus={(e) => e.currentTarget.select()}
            className='my-2 block w-full border-2 px-2 py-1 font-mono text-sm'
          />
          {showQr && (
            <canvas
              ref={setCanvas}
              role='img'
              aria-label='QR code for the room name'
              width={INVITE_QR_PIXELS}
              height={INVITE_QR_PIXELS}
              className='size-40'
            />
          )}
        </div>
      </details>
      <p role='status' className='invite-feedback'>
        {copied}
      </p>
    </section>
  );
}
