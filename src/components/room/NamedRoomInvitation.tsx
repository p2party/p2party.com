import { useEffect, useState } from "react";
import { namedRoomLink } from "../../lib/namedRoomLink";
import { drawInviteQr, INVITE_QR_PIXELS } from "../../lib/inviteQr";
import { Button } from "../button";
import { AlertTitle } from "../alert";
import { getSpokenInvite } from "../../protocol/roomAccess";
import { sharedRoomName } from "../../protocol/roomUiKeys";

export function NamedRoomInvitation({
  room,
  inDialog = false,
}: {
  room: string;
  inDialog?: boolean;
}) {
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
      <p className='invite-instructions'>
        Share these words privately. Your guest enters them at p2party.com.
      </p>
      <dl className='invite-credentials'>
        <div>
          <dt>Room name</dt>
          <dd data-room-invite-name>{name}</dd>
        </div>
        <div>
          <dt>Four-word PIN</dt>
          <dd data-room-invite-pin>
            {invite?.words ?? "Reconnect with your PIN to share it."}
          </dd>
        </div>
      </dl>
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
