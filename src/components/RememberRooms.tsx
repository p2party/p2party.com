import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { openPeerRoom, peerRoomEntry } from "../lib/peerRoom";
import {
  enableRememberedRooms,
  onRememberRooms,
  purgeRememberedRooms,
  rememberRoomsEnabled,
  rememberedRooms,
  takeRememberedRoom,
  type RememberedRoom,
} from "../lib/rememberRoom";
import { Button } from "./button";

export function RememberRooms() {
  const enabled = useSyncExternalStore(
    onRememberRooms,
    rememberRoomsEnabled,
    () => false,
  );
  const [rooms, setRooms] = useState<RememberedRoom[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const present = useRef(false);
  useEffect(() => {
    present.current = true;
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const next = await rememberedRooms();
        if (!active) return;
        setRooms(next);
        clearTimeout(timer);
        if (next.length) {
          const expires = Math.min(...next.map((room) => room.expires));
          timer = setTimeout(refresh, Math.max(1000, expires - Date.now()));
        }
      } catch {
        if (active) setError("This browser couldn’t read your saved rooms.");
      }
    };
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      active = present.current = false;
      clearTimeout(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [enabled]);

  const change = async (on: boolean) => {
    setBusy(true);
    setError("");
    try {
      if (on) await enableRememberedRooms();
      else await purgeRememberedRooms();
    } catch {
      setError(
        on
          ? "This browser couldn’t save rooms. Check your storage permissions."
          : "This browser couldn’t clear saved rooms. Clear this site’s data in your browser.",
      );
    } finally {
      setBusy(false);
    }
  };
  const resume = async (room: RememberedRoom) => {
    setBusy(true);
    setError("");
    try {
      const handoff = await takeRememberedRoom(room);
      if (!present.current || peerRoomEntry().request) return;
      if (!handoff) throw Error("Room unavailable");
      openPeerRoom({ kind: "restore", handoff });
    } catch {
      setRooms((current) =>
        current.filter((r) => r.revision !== room.revision),
      );
      setError(
        "This room expired or opened in another tab. Ask for a new invitation.",
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className='room-start-join' aria-label='Saved rooms'>
      <label className='room-words-choice'>
        <input
          type='checkbox'
          checked={enabled}
          disabled={busy}
          onChange={(e) => void change(e.target.checked)}
        />
        <span>
          <b>Remember rooms on this device</b>
          For rooms with offline text delivery, close the tab to save an
          encrypted return key for up to 24 hours. Anyone using this browser can
          choose Resume room here. Choosing Leave room deletes your key.
        </span>
      </label>
      {enabled && rooms.length > 0 && (
        <ul className='mt-3 flex flex-wrap gap-2'>
          {rooms.map((room, i) => (
            <li key={room.revision}>
              <Button outline disabled={busy} onClick={() => void resume(room)}>
                Resume room {i + 1} ·{" "}
                {new Date(room.savedAt).toLocaleString(undefined, {
                  dateStyle: "short",
                  timeStyle: "short",
                })}
              </Button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p role='alert' className='mt-2 text-sm'>
          {error}
        </p>
      )}
    </section>
  );
}
