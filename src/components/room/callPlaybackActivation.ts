import type { RoomCallKind } from "@p2party/rooms";
import primer from "../../assets/room-playback-primer.mp4?inline";

// A tenth of a second of generated silence and black, embedded in the site.
// A trusted header tap starts the same native element that will play its peer.
const reservePerKind = 8;
let source: string | undefined;
function localPrimer() {
  // The downloaded offline room allows local blob media, including this primer.
  if (!source) {
    const encoded = primer.slice(primer.indexOf(",") + 1);
    const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
    source = URL.createObjectURL(new Blob([bytes], { type: "video/mp4" }));
  }
  return source;
}
type Players = {
  attached: Set<HTMLMediaElement>;
  spare: HTMLMediaElement[];
  activated: WeakSet<HTMLMediaElement>;
};
const rooms = new WeakMap<object, Record<RoomCallKind, Players>>();
function players(room: object, kind: RoomCallKind): Players {
  let entry = rooms.get(room);
  if (!entry) {
    const group = (): Players => ({
      attached: new Set(),
      spare: [],
      activated: new WeakSet(),
    });
    entry = { audio: group(), video: group() };
    rooms.set(room, entry);
  }
  return entry[kind];
}
function make(kind: RoomCallKind) {
  const el = document.createElement(kind);
  el.autoplay = true;
  el.preload = "auto";
  el.setAttribute("disableremoteplayback", "");
  if (el instanceof HTMLVideoElement) {
    el.playsInline = true;
    el.muted = true;
  }
  return el;
}
function prime(el: HTMLMediaElement, bank: Players) {
  if (el.srcObject) return;
  const src = el.getAttribute("src");
  if (src && src !== source) return;
  if (!src) el.src = localPrimer();
  bank.activated.add(el);
  void el.play().catch(() => {});
}

/** Runs inside the local voice or video button's gesture, before capture. */
export function primeRoomPlayback(kind: RoomCallKind, room: object) {
  if (!("ManagedMediaSource" in window)) return;
  const bank = players(room, kind);
  for (const el of bank.attached) prime(el, bank);
  // Late arrivals can claim already-authorized elements. They have no peer,
  // URL on a server, media device or network connection while reserved.
  while (bank.spare.length < reservePerKind) {
    const el = make(kind);
    el.hidden = true;
    document.body.append(el);
    bank.spare.push(el);
    prime(el, bank);
    // Keep an idle element connected during its short, silent native play.
    window.setTimeout(() => {
      if (el.parentNode === document.body && el.hidden) el.remove();
    }, 500);
  }
}

export function takeRoomPlayer(room: object, kind: RoomCallKind) {
  const bank = players(room, kind);
  const el = bank.spare.pop() ?? make(kind);
  el.hidden = false;
  el.dataset.roomPlayback = kind;
  bank.attached.add(el);
  return el;
}

export function releaseRoomPlayer(
  room: object,
  kind: RoomCallKind,
  el: HTMLMediaElement,
) {
  const bank = players(room, kind);
  bank.attached.delete(el);
  el.remove();
  el.pause();
  el.removeAttribute("src");
  el.load();
  el.removeAttribute("aria-label");
  el.controls = false;
  if (bank.activated.has(el) && bank.spare.length < reservePerKind)
    bank.spare.push(el);
}
