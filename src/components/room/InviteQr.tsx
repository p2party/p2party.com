import { useEffect, useRef, useState } from "react";
import { drawInviteQr } from "../../lib/inviteQr";

/** Draw only while the user is showing the invitation. The link stays in this tab. */
export function InviteQr({ url, label }: { url: string; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [failedUrl, setFailedUrl] = useState("");
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    let active = true;
    const draw = async () => {
      if (!context) throw Error("Canvas unavailable.");
      await drawInviteQr(canvas, context, url, () => active);
    };
    void draw().catch(() => {
      if (active) setFailedUrl(url);
    });
    return () => {
      active = false;
      context?.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [url]);
  return failedUrl === url ? (
    <p role='alert'>
      Could not display the QR code. Use Copy link to share the room.
    </p>
  ) : (
    <canvas
      ref={ref}
      role='img'
      aria-label={label}
      className='my-2 block h-auto w-72 max-w-full'
      width={1}
      height={1}
    />
  );
}
