import { useId, useState, useSyncExternalStore, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { nameFromRoomLink } from "../lib/namedRoomLink";
import { RoomConnectionChoice } from "./RoomConnectionChoice";

const onHash = (notify: () => void) => {
  window.addEventListener("hashchange", notify);
  return () => window.removeEventListener("hashchange", notify);
};
export function RoomEntry() {
  const id = useId(),
    navigate = useNavigate();
  const invitedName = useSyncExternalStore(
    onHash,
    () => nameFromRoomLink(window.location.hash),
    () => "",
  );
  const [typedName, setName] = useState<string | undefined>(),
    [pin, setPin] = useState("");
  const [legacy, setLegacy] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const name = typedName ?? invitedName;
  const enter = async (event: FormEvent, link: boolean) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const path = link
        ? await (
            await import("../protocol/roomEntry")
          ).roomEntryPath(legacy, window.location.origin)
        : await (
            await import("../protocol/namedRoom")
          ).openNamedRoom({ create: false, name, words: pin });
      setName(undefined);
      setPin("");
      setLegacy("");
      await navigate(path);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open the room.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className='room-entry' aria-label='Enter a room'>
      <h2>Enter a room</h2>
      <p>Use the name and PIN words your friend gave you.</p>
      <form
        className='room-entry-line named-room-entry'
        onSubmit={(e) => enter(e, false)}
      >
        <label htmlFor={id + "-name"}>
          Two-word room name
          <input
            id={id + "-name"}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder='e.g. Friday Poker'
            maxLength={160}
            required
            autoComplete='off'
            spellCheck={false}
          />
        </label>
        <label htmlFor={id + "-pin"}>
          Four-word PIN
          <input
            id={id + "-pin"}
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            type='password'
            placeholder='Four words, in order'
            maxLength={150}
            required
            autoComplete='off'
            spellCheck={false}
          />
        </label>
        <button type='submit' disabled={busy}>
          {busy ? "Opening…" : "Enter room"}
        </button>
      </form>
      <details className='room-options'>
        <summary>Open a saved room or older invitation</summary>
        <form
          className='room-entry-line named-room-entry'
          onSubmit={(e) => enter(e, true)}
        >
          <label htmlFor={id + "-invite"}>
            Saved name or older invitation
            <input
              id={id + "-invite"}
              value={legacy}
              onChange={(e) => setLegacy(e.target.value)}
              maxLength={2048}
              required
              autoComplete='off'
              autoCapitalize='none'
              spellCheck={false}
            />
          </label>
          <button type='submit' disabled={busy}>
            Open invitation
          </button>
        </form>
      </details>
      {error && <p role='alert'>{error}</p>}
      <RoomConnectionChoice />
    </section>
  );
}
