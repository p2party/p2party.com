import { useCallback, useEffect, useState, type ReactNode } from "react";
import { XMarkIcon } from "@heroicons/react/20/solid";

const TONE = {
  info: "border-zinc-950 bg-white text-zinc-800 dark:border-zinc-200 dark:bg-zinc-950 dark:text-zinc-200",
  bad: "border-red-700 bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200",
};

/**
 * One thing the room has to say under its header: a host changed, a link
 * dropped, a message could not be sent. Problems are announced at once;
 * everything else politely.
 */
export function RoomNotice({
  tone = "info",
  label,
  persistent = false,
  onDismiss,
  children,
}: {
  tone?: keyof typeof TONE;
  persistent?: boolean;
  onDismiss?: () => void;
  /** Names the notice for assistive technology when its words change. */
  label?: string;
  children: ReactNode;
}) {
  const [closed, setClosed] = useState(false);
  const [reading, setReading] = useState(false);
  const dismiss = useCallback(() => {
    setClosed(true);
    onDismiss?.();
  }, [onDismiss]);
  useEffect(() => {
    if (closed || persistent || reading) return;
    const timer = window.setTimeout(dismiss, 8_000);
    return () => window.clearTimeout(timer);
  }, [closed, persistent, reading, dismiss]);
  if (closed) return null;
  return (
    <div
      role={tone === "bad" ? "alert" : "status"}
      aria-label={label}
      onFocus={() => setReading(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setReading(false);
      }}
      className={`room-notice shadow-brutal-sm pointer-events-auto relative mx-3 mb-2 flex max-w-md items-start gap-2 border-2 py-2 pr-1 pl-3 text-sm lg:mx-5 ${TONE[tone]}`}
    >
      <div className='min-w-0 flex-1'>{children}</div>
      {!persistent && (
        <button
          type='button'
          aria-label='Dismiss room notification'
          onClick={dismiss}
          className='-my-1 inline-flex size-8 shrink-0 cursor-pointer items-center justify-center'
        >
          <XMarkIcon aria-hidden='true' className='size-4' />
        </button>
      )}
    </div>
  );
}
