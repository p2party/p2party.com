import { useEffect, useEffectEvent, useRef, useState } from "react";
import { frameReader } from "../../lib/qrFrames";

type Progress = { have: number; total: number };

/**
 * Reads a room code or reply the other device is showing, through this
 * device's camera. Frames are read here and never leave the tab; the camera
 * stops as soon as the text is whole, or when this closes.
 */
export function CodeScanner({ onCode }: { onCode: (text: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [progress, setProgress] = useState<Progress>();
  const [problem, setProblem] = useState("");
  const found = useEffectEvent(onCode);
  useEffect(() => {
    const player = video.current;
    if (!player) return;
    let active = true;
    let stopLoop: (() => void) | undefined;
    let stopCamera: (() => void) | undefined;
    const finish = () => {
      active = false;
      stopLoop?.();
      stopCamera?.();
      player.srcObject = null;
    };
    const start = async () => {
      const { QRCanvas, frameLoop, rearCamera } = await import("qr/dom.js");
      const camera = await rearCamera(player);
      stopCamera = () => camera.stop();
      if (!active) return finish();
      const reader = new QRCanvas();
      const next = frameReader();
      let busy = false;
      stopLoop = frameLoop(async () => {
        if (busy || !active) return;
        busy = true;
        let complete: string | undefined;
        try {
          const read = await camera.readFrame(reader, true);
          const text = Array.isArray(read)
            ? read.find((one) => typeof one === "string")
            : read;
          const step = text ? next(text) : undefined;
          if (!active || !step) return;
          if ("done" in step) {
            finish();
            complete = step.done;
          } else
            setProgress((was) =>
              was?.have === step.have && was.total === step.total ? was : step,
            );
        } catch {
          if (active) {
            setProblem("The camera could not read the code. Paste it instead.");
            finish();
          }
        } finally {
          busy = false;
        }
        if (complete) found(complete);
      }, player);
    };
    void start().catch(() => {
      if (active)
        setProblem(
          "This device would not open its camera. Paste the code instead.",
        );
      finish();
    });
    return finish;
  }, []);
  return (
    <div className='vol-scanner'>
      {problem ? (
        <p className='vol-error' role='alert'>
          {problem}
        </p>
      ) : (
        <>
          <video ref={video} playsInline muted aria-label='Camera' />
          <p className='m-0 text-sm' role='status'>
            {progress?.have
              ? `Received ${progress.have} of ${progress.total} frames…`
              : "Point the camera at the code on the other device."}
          </p>
        </>
      )}
    </div>
  );
}
