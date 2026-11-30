import { useState, useId } from "react";
import { PencilIcon } from "@heroicons/react/20/solid";
import { roomDisplayName, saveRoomName } from "../../protocol/roomUiKeys";

export function RoomName({ roomUrl }: { roomUrl: string }) {
  const [name, setName] = useState(() => roomDisplayName(roomUrl));
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name),
    [error, setError] = useState("");
  const id = useId();
  if (!editing)
    return (
      <div className='room-name'>
        <h1 title={name}>{name}</h1>
        <button
          type='button'
          className='edit-room-name'
          title='Rename on this device'
          aria-label='Rename on this device'
          onClick={() => {
            setValue(name);
            setEditing(true);
          }}
        >
          <PencilIcon aria-hidden='true' className='size-4' />
        </button>
      </div>
    );
  return (
    <form
      className='room-name'
      onSubmit={(event) => {
        event.preventDefault();
        if (!value.trim()) return;
        try {
          saveRoomName(roomUrl, value);
          setName(roomDisplayName(roomUrl));
          setEditing(false);
          setError("");
        } catch {
          setError("Your browser could not save this name.");
        }
      }}
    >
      <label htmlFor={id}>Name on this device</label>
      <input
        id={id}
        value={value}
        onChange={(e) => setValue(e.target.value)}
        maxLength={64}
        required
        autoComplete='off'
      />
      <button type='submit'>Save name</button>
      <button type='button' onClick={() => setEditing(false)}>
        Cancel
      </button>
      {error && <span role='alert'>{error}</span>}
    </form>
  );
}
