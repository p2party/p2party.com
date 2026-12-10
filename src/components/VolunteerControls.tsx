import { useId, useState, useSyncExternalStore } from "react";
import { subscribeTimeline, timelineReport } from "@p2party/rooms";
import { useCopy } from "../hooks/useCopy";
import type { FormEvent, ReactNode } from "react";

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

/**
 * qr: also offer the code as QR codes for another device's camera, closed
 * until asked for. The caller names what it is, for people who cannot see it.
 */
export function CopyPrivateCode({
  value,
  label,
  qr,
}: {
  value: string;
  label: string;
  qr?: ReactNode;
}) {
  const { result, copy } = useCopy();
  const [qrOpen, setQrOpen] = useState(false);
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
        {qr && (
          <button
            type='button'
            className='vol-secondary'
            aria-expanded={qrOpen}
            onClick={() => setQrOpen((open) => !open)}
          >
            {qrOpen ? "Hide QR code" : "Show QR code"}
          </button>
        )}
        {result === "copied" && (
          <span className='sr-only' role='status'>
            Copied
          </span>
        )}
      </div>
      {qr && qrOpen && qr}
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

const noSubscription = () => () => {};
const hasCamera = () => !!navigator.mediaDevices?.getUserMedia;

/**
 * scan: also offer to read the code from another device's screen with this
 * device's camera, on devices that have one. The code lands in the field and
 * is sent as if pasted, so a wrong one shows the same problem.
 */
export function PastePrivateCode({
  label,
  action,
  problem,
  accept,
  scan,
}: {
  label: string;
  action: string;
  problem: string;
  accept: (value: string) => void | Promise<void>;
  scan?: (onCode: (code: string) => void) => ReactNode;
}) {
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [scanning, setScanning] = useState(false);
  const cameraHere = useSyncExternalStore(
    noSubscription,
    hasCamera,
    () => false,
  );
  const fieldId = useId();
  const errorId = fieldId + "-error";
  const send = async (text: string) => {
    if (busy || !text.trim()) return;
    setBusy(true);
    setFailed(false);
    try {
      await accept(text.trim());
      setValue("");
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void send(value);
  };
  const scanned = (code: string) => {
    setScanning(false);
    setValue(code);
    void send(code);
  };
  const scannable = !!scan && cameraHere;
  const submitButton = (
    <button
      className='ex-button'
      type='submit'
      disabled={busy || !value.trim()}
    >
      {action}
    </button>
  );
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
      {scannable ? (
        <div className='grid grid-cols-[1fr_auto] items-center gap-x-3'>
          {submitButton}
          <button
            type='button'
            className='vol-secondary'
            aria-expanded={scanning}
            onClick={() => setScanning((on) => !on)}
          >
            {scanning ? "Stop scanning" : "Scan QR code"}
          </button>
        </div>
      ) : (
        submitButton
      )}
      {scannable && scanning && scan(scanned)}
      {failed && (
        <p className='vol-error' id={errorId} role='alert'>
          {problem}
        </p>
      )}
    </form>
  );
}
