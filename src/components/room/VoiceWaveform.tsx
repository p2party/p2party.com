import { useEffect, useRef, type RefObject } from "react";
import type { RoomCalls } from "@p2party/rooms";

const bars = Array.from({ length: 9 }, (_, index) => index);

/** Present measured levels without changing room snapshots or the media element. */
export function VoiceWaveform({
  session,
  peer,
  active,
  player,
}: {
  session: Pick<RoomCalls, "voiceLevel">;
  peer?: string;
  active: boolean;
  player?: RefObject<HTMLMediaElement | null>;
}) {
  const display = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const meter = display.current;
    if (!meter) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    const history: number[] = bars.map(() => 0);
    const columns = Array.from(meter.children) as HTMLElement[];
    let timer: ReturnType<typeof setInterval> | undefined;
    const paint = (level: number | undefined) => {
      const value = level ?? 0;
      history.shift();
      history.push(value);
      columns.forEach((column, i) => {
        // In reduced motion mode a stationary meter changes fill in three steps.
        const height = reduced.matches ? 0.55 : 0.14 + 0.86 * history[i];
        column.style.transform = `scaleY(${height})`;
        column.style.opacity =
          reduced.matches && i >= Math.ceil(value * 3) * 3 ? "0.24" : "1";
      });
      meter.setAttribute("aria-valuenow", String(Math.round(value * 100)));
      meter.setAttribute(
        "aria-valuetext",
        !active
          ? "Inactive"
          : level === undefined
            ? "Level unavailable"
            : value < 0.08
              ? "Quiet"
              : `${Math.round(value * 100)} percent`,
      );
    };
    const read = () =>
      paint(session.voiceLevel(peer, player?.current?.currentTime));
    const reset = () => {
      clearInterval(timer);
      history.fill(0);
      if (!active || document.hidden) {
        paint(undefined);
        return;
      }
      read();
      timer = setInterval(read, reduced.matches ? 800 : 120);
    };
    reset();
    reduced.addEventListener("change", reset);
    document.addEventListener("visibilitychange", reset);
    return () => {
      clearInterval(timer);
      reduced.removeEventListener("change", reset);
      document.removeEventListener("visibilitychange", reset);
    };
  }, [session, peer, active, player]);
  return (
    <span
      ref={display}
      role='meter'
      aria-label={peer ? "Incoming voice level" : "Your microphone level"}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={0}
      aria-valuetext={active ? "Level unavailable" : "Inactive"}
      className={`inline-flex h-4 w-9 shrink-0 items-center justify-between ${active ? "text-emerald-600 dark:text-emerald-400" : "text-zinc-400"}`}
    >
      {bars.map((i) => (
        <span
          key={i}
          aria-hidden='true'
          className='h-full w-0.5 rounded-full bg-current'
          style={{ transform: "scaleY(0.14)" }}
        />
      ))}
    </span>
  );
}
