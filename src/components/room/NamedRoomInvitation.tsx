import { useEffect, useState } from "react";
import { namedRoomLink } from "../../lib/namedRoomLink";
import { drawInviteQr, INVITE_QR_PIXELS } from "../../lib/inviteQr";
import { Button } from "../button";
import { getSpokenInvite } from "../../protocol/roomAccess";
import { sharedRoomName } from "../../protocol/roomUiKeys";

export function NamedRoomInvitation({ room }: { room: string }) {
  const invite = getSpokenInvite(room);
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
  return (
    <section
      aria-label='Room invitation'
      className='shadow-brutal-sm mx-3 my-3 border-2 border-zinc-950 bg-white p-5 lg:mx-0 dark:border-zinc-200 dark:bg-zinc-950'
    >
      <h2 className='text-2xl font-extrabold tracking-tight'>
        Invite someone to your room
      </h2>
      <p className='mt-2 max-w-prose text-sm'>
        Ask them to open p2party.com, enter this room name and type the four PIN
        words in order.
      </p>
      <dl className='my-4 space-y-3'>
        <div>
          <dt className='font-mono text-xs font-bold uppercase'>Room name</dt>
          <dd className='text-xl font-bold' data-room-invite-name>
            {name}
          </dd>
        </div>
        <div>
          <dt className='font-mono text-xs font-bold uppercase'>
            Four-word PIN
          </dt>
          <dd className='font-mono text-lg' data-room-invite-pin>
            {invite?.words ??
              "Reconnect with your PIN words to share them again."}
          </dd>
        </div>
      </dl>
      {invite && (
        <>
          <Button color='orange' onClick={copy}>
            Copy name and PIN
          </Button>
          <p role='status' className='mt-1 text-sm'>
            {copied}
          </p>
          <details className='room-options'>
            <summary>Reading the words aloud?</summary>
            <p>
              Your guest can add <strong>{invite.checkWord}</strong> as a fifth
              word to catch a mistake in the name or PIN.
            </p>
          </details>
        </>
      )}
      <details
        className='room-options'
        onToggle={(e) => setShowQr(e.currentTarget.open)}
      >
        <summary>Share the room name by link or QR code</summary>
        <p>
          Opening this link fills in the room name. Give your guest the four PIN
          words privately.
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
      </details>
    </section>
  );
}
