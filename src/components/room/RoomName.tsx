import { useState, useId } from "react";
import { PencilIcon } from "@heroicons/react/20/solid";

/**
 * The room's name in the header. A room that can be renamed on this device
 * passes `rename`, which saves the name and returns the one now shown.
 */
export function RoomName({
  name: given,
  rename,
}: {
  name: string;
  rename?: (name: string) => string;
}) {
  const [renamed, setName] = useState<string>();
  const name = renamed ?? given;
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name),
    [error, setError] = useState("");
  const id = useId();
  if (!editing || !rename)
    return (
      <div className='room-name'>
        <h1 title={name}>{name}</h1>
        {rename && (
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
        )}
      </div>
    );
  return (
    <form
      className='room-name'
      onSubmit={(event) => {
        event.preventDefault();
        if (!value.trim()) return;
        try {
          setName(rename(value));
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
