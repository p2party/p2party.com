import {
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  type RefObject,
} from "react";
import type { RoomCallKind } from "@p2party/rooms";
import { releaseRoomPlayer, takeRoomPlayer } from "./callPlaybackActivation";

const events = [
  "volumechange",
  "playing",
  "timeupdate",
  "canplay",
  "waiting",
  "stalled",
  "pause",
  "ended",
  "error",
] as const;
export type RoomPlayerEvents = Partial<
  Record<(typeof events)[number], (player: HTMLMediaElement) => void>
>;

/** Mount the exact element Safari authorized, including when a peer arrives later. */
export function RoomPlaybackElement({
  room,
  kind,
  player,
  label,
  controls,
  className,
  handlers,
}: {
  room: object;
  kind: RoomCallKind;
  player: RefObject<HTMLMediaElement | null>;
  label?: string;
  controls: boolean;
  className: string;
  handlers: RoomPlayerEvents;
}) {
  const host = useRef<HTMLSpanElement>(null);
  const native = useRef<HTMLMediaElement>(null);
  const currentHandlers = useRef(handlers);
  useLayoutEffect(() => {
    currentHandlers.current = handlers;
  }, [handlers]);
  useLayoutEffect(() => {
    const target = host.current;
    if (!target) return;
    const el = takeRoomPlayer(room, kind);
    target.append(el);
    native.current = el;
    const seen = (event: Event) => {
      currentHandlers.current[event.type as (typeof events)[number]]?.(el);
    };
    for (const name of events) el.addEventListener(name, seen);
    return () => {
      for (const name of events) el.removeEventListener(name, seen);
      if (native.current === el) native.current = null;
      releaseRoomPlayer(room, kind, el);
    };
  }, [room, kind]);
  useImperativeHandle<HTMLMediaElement | null, HTMLMediaElement | null>(
    player,
    () => native.current,
  );
  useLayoutEffect(() => {
    const el = native.current;
    if (!el) return;
    el.className = className;
    el.controls = controls;
    if (label) el.setAttribute("aria-label", label);
    else el.removeAttribute("aria-label");
  }, [room, kind, label, controls, className]);
  return <span ref={host} className='contents' />;
}
