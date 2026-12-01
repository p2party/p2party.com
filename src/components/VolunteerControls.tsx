import { useState } from "react";
import type { FormEvent } from "react";

export function CopyPrivateCode({
  value,
  label,
}: {
  value: string;
  label: string;
}) {
  const [result, setResult] = useState<"idle" | "copied" | "manual">("idle");
  return (
    <div>
      <button
        type='button'
        className='vol-secondary'
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setResult("copied");
          } catch {
            setResult("manual");
          }
        }}
      >
        {label}
      </button>
      {result === "copied" && (
        <span className='vol-note' role='status'>
          {" "}
          Copied
        </span>
      )}
      {result === "manual" && (
        <label className='vol-field'>
          Select and copy
          <textarea
            readOnly
            value={value}
            onFocus={(event) => event.target.select()}
            spellCheck={false}
          />
        </label>
      )}
    </div>
  );
}

export function PastePrivateCode({
  label,
  action,
  problem,
  accept,
}: {
  label: string;
  action: string;
  problem: string;
  accept: (value: string) => void | Promise<void>;
}) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !value.trim()) return;
    setBusy(true);
    setFailed(false);
    try {
      await accept(value.trim());
      setValue("");
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className='vol-paste' onSubmit={submit}>
      <label className='vol-field'>
        {label}
        <textarea
          rows={2}
          spellCheck={false}
          autoCapitalize='none'
          autoCorrect='off'
          autoComplete='off'
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
            setFailed(false);
          }}
        />
      </label>
      <button
        className='ex-button'
        type='submit'
        disabled={busy || !value.trim()}
      >
        {action}
      </button>
      {failed && (
        <p className='vol-error' role='alert'>
          {problem}
        </p>
      )}
    </form>
  );
}

export function NetworkChoice({
  enabled,
  change,
}: {
  enabled: boolean;
  change: (value: boolean) => void;
}) {
  return (
    <details className='vol-options'>
      <summary>Connecting from different networks?</summary>
      <label className='vol-check'>
        <input
          type='checkbox'
          checked={enabled}
          onChange={(event) => change(event.target.checked)}
        />
        Ask p2party’s STUN service for my public address
      </label>
      <p className='vol-note'>
        This lookup helps other devices reach this browser across networks. The
        service sees your address and the time. Each person chooses for their
        own device. Some networks require a relay and cannot connect here.
      </p>
    </details>
  );
}
