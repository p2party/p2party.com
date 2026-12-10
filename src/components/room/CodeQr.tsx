import { useEffect, useMemo, useRef, useState } from "react";
import { FRAME_QR_SIZE, drawInviteQr } from "../../lib/inviteQr";
import { qrFrames } from "../../lib/qrFrames";

const FRAME_MS = 280;

/**
 * A room code or reply as codes a phone camera reads, for two devices that
 * share a table, without an introduction server. A long text plays as a loop of codes, so this
 * moves only while the user has chosen to show it. The text stays in this tab.
 */
export function CodeQr({ text, label }: { text: string; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [failedText, setFailedText] = useState("");
  const frames = useMemo(() => {
    try {
      return qrFrames(text);
    } catch {
      return undefined;
    }
  }, [text]);
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!frames || !canvas) return;
    let active = true;
    let busy = false;
    let at = 0;
    const show = async () => {
      if (busy) return;
      busy = true;
      try {
        if (!context) throw Error("Canvas unavailable.");
        const frame = frames[at]!;
        at = (at + 1) % frames.length;
        await drawInviteQr(canvas, context, frame, () => active, FRAME_QR_SIZE);
      } catch {
        if (active) setFailedText(text);
      } finally {
        busy = false;
      }
    };
    void show();
    const timer = frames.length > 1 ? setInterval(show, FRAME_MS) : undefined;
    return () => {
      active = false;
      clearInterval(timer);
      context?.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [frames, text]);
  return !frames || failedText === text ? (
    <p role='alert'>Could not display the QR code. Use Copy to share it.</p>
  ) : (
    <>
      <canvas
        ref={ref}
        role='img'
        aria-label={label}
        className='my-2 block h-auto w-72 max-w-full'
        width={1}
        height={1}
      />
      <p className='m-0 text-sm'>
        {frames.length > 1
          ? `Hold the other device's camera to this until it has all ${frames.length} parts.`
          : "Scan this with the other device's camera."}
      </p>
    </>
  );
}
