import { useId, useState } from "react";
import { InviteQr } from "./room/InviteQr";
import type { FormEvent } from "react";

export function CopyPrivateCode({
  value,
  label,
  qrLabel,
}: {
  qrLabel?: string;
  value: string;
  label: string;
}) {
  const [showQr, setShowQr] = useState(false);
  const qrId = useId();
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
      {qrLabel && (
        <button
          type='button'
          className='vol-secondary'
          aria-expanded={showQr}
          aria-controls={showQr ? qrId : undefined}
          onClick={() => setShowQr(!showQr)}
        >
          {showQr ? "Hide QR code" : "Show QR code"}
        </button>
      )}
      {qrLabel && showQr && (
        <div id={qrId}>
          <InviteQr url={value} label={qrLabel} />
          <p className='vol-note'>
            Scan with the phone’s camera to join. Share this code only with
            people you want in the group.
          </p>
        </div>
      )}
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
        If you’re on different Wi-Fi or mobile networks, each person can enable
        this before connecting. p2party’s address service (STUN) sees your IP
        address and the time of the lookup. Chat and files stay with the peers.
      </p>
    </div>
  );
}
