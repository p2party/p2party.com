import { useId, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { RoomConnectionChoice } from "./RoomConnectionChoice";

export function RoomEntry() {
  const id = useId(),
    navigate = useNavigate();
  const [value, setValue] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const enter = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const { roomEntryPath } = await import("../protocol/roomEntry");
      const path = await roomEntryPath(value, window.location.origin);
      setValue("");
      await navigate(path);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not open the room.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={enter} className='room-entry' aria-label='Enter a room'>
      <label htmlFor={id}>Enter a room</label>
      <p id={id + "-help"}>
        Use a saved room name on this device, or paste the invite link or 24
        room words a friend sent you.
      </p>
      <div className='room-entry-line'>
        <input
          id={id}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setError("");
          }}
          placeholder='Room name, invite link or 24 words'
          required
          maxLength={2048}
          autoComplete='off'
          autoCorrect='off'
          autoCapitalize='none'
          spellCheck={false}
          aria-describedby={id + "-help"}
          aria-invalid={Boolean(error)}
        />
        <button type='submit' disabled={busy}>
          {busy ? "Opening…" : "Enter room"}
        </button>
      </div>
      {error && <p role='alert'>{error}</p>}
      <RoomConnectionChoice />
    </form>
  );
}
