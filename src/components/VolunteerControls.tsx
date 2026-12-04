import { useId, useRef, useState, useSyncExternalStore } from "react";
import { subscribeTimeline, timelineReport } from "../lib/connectionTimeline";
import { InviteQr } from "./room/InviteQr";
import type { FormEvent, ReactNode } from "react";

export function CopyPrivateCode({
  value,
  label,
  qrLabel,
  children,
}: {
  qrLabel?: string;
  children?: ReactNode;
  value: string;
  label: string;
}) {
  const [showQr, setShowQr] = useState(false);
  const qrId = useId();
  const qrDialog = useRef<HTMLDialogElement>(null);
  const [result, setResult] = useState<"idle" | "copied" | "manual">("idle");
  return (
    <div className='vol-copy'>
      <div className='vol-copy-actions'>
        <button
          type='button'
          className={qrLabel ? "ex-button" : "vol-secondary"}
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
          {result === "copied" && <span aria-hidden='true'> ✓</span>}
        </button>
        {qrLabel && (
          <button
            type='button'
            className='vol-secondary'
            aria-haspopup='dialog'
            aria-controls={qrId}
            onClick={() => {
              setShowQr(true);
              qrDialog.current?.showModal();
            }}
          >
            Show QR code
          </button>
        )}
        {children}
        {result === "copied" && (
          <span className='sr-only' role='status'>
            Copied
          </span>
        )}
      </div>
      {qrLabel && (
        <dialog
          className='group-qr-dialog site-tokens'
          ref={qrDialog}
          id={qrId}
          aria-label={qrLabel}
          onCancel={(event) => event.stopPropagation()}
          onClose={(event) => {
            event.stopPropagation();
            setShowQr(false);
          }}
        >
          {showQr && <InviteQr url={value} label={qrLabel} />}
          <p>Scan with a phone camera to join.</p>
          <form method='dialog'>
            <button type='submit' className='vol-secondary'>
              Hide QR code
            </button>
          </form>
        </dialog>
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

export function ConnectionReport() {
  const report = useSyncExternalStore(
    subscribeTimeline,
    timelineReport,
    () => "",
  );
  if (!report) return null;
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
  selected,
}: {
  enabled: boolean;
  change: (value: boolean) => void;
  selected?: import("../lib/roomLookup").LookupHint | null;
}) {
  const detail = useId();
  return (
    <div className='vol-options'>
      <label className='vol-check'>
        <input
          type='checkbox'
          checked={enabled}
          aria-describedby={detail}
          onChange={(event) => change(event.target.checked)}
        />
        Help this device connect across different networks
      </label>
      <p className='vol-note' id={detail}>
        {selected === undefined ? (
          <>
            If you’re on different Wi-Fi or mobile networks, each person can
            enable this before connecting. p2party’s address service (STUN) sees
            your IP address and the time of the lookup. Chat and files stay with
            the peers.
          </>
        ) : selected ? (
          <>
            <bdi>{selected.name}</bdi> at <bdi>{selected.origin}</bdi> provides{" "}
            <bdi>{selected.url}</bdi> and can see your IP and request time.
          </>
        ) : (
          "The browsers try without STUN. Some networks may fail to connect."
        )}
      </p>
    </div>
  );
}
