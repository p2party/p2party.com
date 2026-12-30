import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { openPeerRoom, peerRoomEntry } from "../lib/peerRoom";
import {
  discardRememberedRoom,
  enableRememberedRooms,
  onRememberRooms,
  purgeRememberedRooms,
  rememberRoomsEnabled,
  rememberedRooms,
  takeRememberedRoom,
  type RememberedRoom,
} from "../lib/rememberRoom";
import { Alert, AlertActions, AlertDescription, AlertTitle } from "./alert";
import { Button } from "./button";

const savedTime = (room: RememberedRoom) =>
  new Date(room.savedAt).toLocaleString(undefined, {
    dateStyle: "short",
    timeStyle: "short",
  });

function expiryLabel(ms: number) {
  if (ms <= 0) return "Expired";
  if (ms < 60_000) return "Expires in under a minute";
  const minutes = Math.ceil(ms / 60_000);
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  return (
    "Expires in " +
    [hours && hours + "h", remainder && remainder + "m"]
      .filter(Boolean)
      .join(" ")
  );
}

export function RememberRooms() {
  const enabled = useSyncExternalStore(
    onRememberRooms,
    rememberRoomsEnabled,
    () => false,
  );
  const [rooms, setRooms] = useState<RememberedRoom[]>([]);
  const [now, setNow] = useState(0);
  const [revision, setRevision] = useState(0);
  const [confirm, setConfirm] = useState<RememberedRoom | "all" | null>(null);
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
        setNow(Date.now());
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
  }, [enabled, revision]);

  // Update the countdown without reading every encrypted record each minute.
  useEffect(() => {
    if (!rooms.length) return;
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, [rooms.length]);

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
  const forget = async (room: RememberedRoom) => {
    setBusy(true);
    setError("");
    try {
      if (!(await discardRememberedRoom(room)))
        setError("This saved room changed or expired. Check the updated list.");
    } catch {
      setError("Couldn’t confirm that this room’s local data was cleared.");
    } finally {
      setRevision((value) => value + 1);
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
          onChange={(e) => {
            if (!e.target.checked && rooms.length) setConfirm("all");
            else void change(e.target.checked);
          }}
        />
        <span>
          <b>Remember rooms on this device</b>
          In rooms with offline texts, choose “Save and close” or close the tab
          to save an encrypted return key for up to 24 hours. Anyone using this
          browser profile can resume. “Leave and clear” deletes your key and
          local history.
        </span>
      </label>
      {enabled && rooms.length > 0 && (
        <ul className='mt-3 grid gap-3'>
          {rooms.map((room, i) => (
            <li
              key={room.revision}
              className='flex flex-wrap items-center gap-2'
            >
              <Button
                outline
                disabled={busy || room.expires <= now}
                aria-describedby={`saved-room-${i}`}
                onClick={() => void resume(room)}
              >
                Resume room {i + 1}
              </Button>
              <span
                id={`saved-room-${i}`}
                className='order-last w-full text-sm sm:order-none sm:w-auto'
              >
                Saved {savedTime(room)} · {expiryLabel(room.expires - now)}
              </span>
              <Button
                plain
                aria-label={`Forget room ${i + 1}`}
                disabled={busy}
                onClick={() => setConfirm(room)}
              >
                Forget
              </Button>
            </li>
          ))}
        </ul>
      )}
      {enabled && confirm && (
        <Alert open onClose={() => setConfirm(null)}>
          <AlertTitle>
            {confirm === "all"
              ? "Stop remembering rooms?"
              : "Forget this room?"}
          </AlertTitle>
          <AlertDescription>
            {confirm === "all"
              ? "This deletes all saved return keys in this browser profile."
              : `This removes the return key and local history for the room saved ${savedTime(confirm)}.`}{" "}
            Rejoining with a link won’t recover missed texts.
          </AlertDescription>
          <AlertActions>
            <Button plain data-autofocus onClick={() => setConfirm(null)}>
              Cancel
            </Button>
            <Button
              color='red'
              onClick={() => {
                setConfirm(null);
                if (confirm === "all") void change(false);
                else void forget(confirm);
              }}
            >
              {confirm === "all" ? "Delete all return keys" : "Forget room"}
            </Button>
          </AlertActions>
        </Alert>
      )}
      {error && (
        <p role='alert' className='mt-2 text-sm'>
          {error}
        </p>
      )}
    </section>
  );
}
