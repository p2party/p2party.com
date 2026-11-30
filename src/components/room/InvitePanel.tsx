import { RoomInviteWords } from "./RoomInviteWords";
import { useEffect, useId, useState } from "react";

import { Button } from "../button";
import { drawInviteQr, INVITE_QR_PIXELS } from "../../lib/inviteQr";
import { INVITE_PIN, INVITE_WHO } from "../../lib/inviteWords";

export interface InvitePanelProps {
  inviteUrl: string;
  pinRequired: boolean;
  /** Whether this browser has the Web Share API. */
  canShare: boolean;
}

/**
 * What a room shows while the person who made it is alone in it: that the
 * room is ready, the link to send, and the ways to send it. Without it a new
 * room was an empty page with an orange badge, and the link sat behind a
 * sidebar item or an unlabelled icon.
 */
const InvitePanel = ({
  inviteUrl,
  pinRequired,
  canShare,
}: InvitePanelProps) => {
  const headingId = useId();
  const linkId = useId();
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const [drawnUrl, setDrawnUrl] = useState("");
  const [copied, setCopied] = useState({ inviteUrl: "", text: "" });
  const copyStatus = copied.inviteUrl === inviteUrl ? copied.text : "";

  useEffect(() => {
    if (!canvas || inviteUrl.length === 0) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let current = true;
    // A code that cannot be drawn leaves the box empty; the link and its two
    // buttons above it still work, so there is nothing to report.
    void drawInviteQr(canvas, ctx, inviteUrl, () => current)
      .then((drawn) => {
        if (current && drawn) setDrawnUrl(inviteUrl);
      })
      .catch(() => {
        if (current) setDrawnUrl("");
      });
    return () => {
      current = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [canvas, inviteUrl]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied({ inviteUrl, text: "Link copied." });
    } catch {
      setCopied({
        inviteUrl,
        text: "Could not copy. Select the link and copy it yourself.",
      });
    }
  };

  const share = async () => {
    try {
      await navigator.share({ title: "Join my p2party room", url: inviteUrl });
    } catch {
      // Closing the share sheet rejects too; the link is still on screen.
    }
  };

  return (
    <section
      aria-labelledby={headingId}
      className='shadow-brutal-sm mx-3 my-3 border-2 border-zinc-950 bg-white p-5 sm:p-6 lg:mx-0 dark:border-zinc-200 dark:bg-zinc-950'
    >
      <div className='flex flex-col gap-5 sm:flex-row sm:items-start'>
        <div className='min-w-0 flex-1'>
          <h2
            id={headingId}
            className='text-2xl font-extrabold tracking-tight text-zinc-950 dark:text-white'
          >
            Your room is ready
          </h2>
          <p className='mt-2 max-w-prose text-base leading-relaxed text-zinc-600 dark:text-zinc-300'>
            {INVITE_WHO}
            {pinRequired && <> {INVITE_PIN}</>}
          </p>

          <label
            htmlFor={linkId}
            className='mt-4 block font-mono text-xs font-bold tracking-[0.12em] text-zinc-500 uppercase dark:text-zinc-400'
          >
            Invitation link
          </label>
          <input
            id={linkId}
            readOnly
            value={inviteUrl}
            onFocus={(event) => event.currentTarget.select()}
            className='mt-1 block w-full min-w-0 border-2 border-zinc-950 bg-white px-3 py-2 font-mono text-sm text-zinc-950 dark:border-zinc-200 dark:bg-black dark:text-white'
          />

          <RoomInviteWords key={inviteUrl} inviteUrl={inviteUrl} />
          <div className='mt-3 flex flex-wrap items-center gap-2'>
            <Button
              color='orange'
              onClick={copy}
              className='shadow-brutal-sm cursor-pointer rounded-none border-2 border-zinc-950 dark:border-zinc-200'
            >
              Copy link
            </Button>
            {canShare && (
              <Button
                outline
                onClick={share}
                className='cursor-pointer rounded-none border-2 border-zinc-950 dark:border-zinc-200'
              >
                Share
              </Button>
            )}
            <p
              aria-live='polite'
              className='min-h-5 text-sm text-zinc-600 dark:text-zinc-300'
            >
              {copyStatus}
            </p>
          </div>
        </div>

        <canvas
          ref={setCanvas}
          role='img'
          aria-hidden={drawnUrl !== inviteUrl}
          aria-label={
            drawnUrl === inviteUrl
              ? "QR code of the invitation link"
              : undefined
          }
          width={INVITE_QR_PIXELS}
          height={INVITE_QR_PIXELS}
          className='size-40 shrink-0 self-center border-2 border-zinc-950 sm:self-start dark:border-zinc-200'
        />
      </div>
    </section>
  );
};

export default InvitePanel;
