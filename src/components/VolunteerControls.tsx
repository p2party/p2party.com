import { useId, useState, useSyncExternalStore } from "react";
import { subscribeTimeline, timelineReport } from "@p2party/rooms";
import { useCopy } from "../hooks/useCopy";
import type { FormEvent } from "react";

/** Text to select and copy by hand, when the browser refused the clipboard. */
export const SelectToCopy = ({ value }: { value: string }) => (
  <label className='vol-field'>
    Select and copy
    <textarea
      readOnly
      value={value}
      onFocus={(event) => event.target.select()}
      spellCheck={false}
    />
  </label>
);

export function CopyPrivateCode({
  value,
  label,
}: {
  value: string;
  label: string;
}) {
  const { result, copy } = useCopy();
  return (
    <div className='vol-copy'>
      <div className='vol-copy-actions'>
        <button
          type='button'
          className='vol-secondary'
          onClick={() => void copy(value)}
        >
          {label}
          {result === "copied" && <span aria-hidden='true'> ✓</span>}
        </button>
        {result === "copied" && (
          <span className='sr-only' role='status'>
            Copied
          </span>
        )}
      </div>
      {result === "manual" && <SelectToCopy value={value} />}
    </div>
  );
}

/** The connection timeline, for a bug report. copyOnly: just its button. */
export function ConnectionReport({ copyOnly = false }: { copyOnly?: boolean }) {
  const report = useSyncExternalStore(
    subscribeTimeline,
    timelineReport,
    () => "",
  );
  if (!report) return null;
  if (copyOnly)
    return <CopyPrivateCode value={report} label='Copy connection report' />;
  return (
    <div className='my-2'>
      <details>
        <summary>Connection report</summary>
        <pre className='text-xs break-words whitespace-pre-wrap'>{report}</pre>
      </details>
      <CopyPrivateCode value={report} label='Copy connection report' />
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
  const fieldId = useId();
  const errorId = fieldId + "-error";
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
      <div className='vol-field'>
        <label htmlFor={fieldId}>{label}</label>
        <textarea
          id={fieldId}
          aria-invalid={failed || undefined}
          aria-describedby={failed ? errorId : undefined}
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
      </div>
      <button
        className='ex-button'
        type='submit'
        disabled={busy || !value.trim()}
      >
        {action}
      </button>
      {failed && (
        <p className='vol-error' id={errorId} role='alert'>
          {problem}
        </p>
      )}
    </form>
  );
}
