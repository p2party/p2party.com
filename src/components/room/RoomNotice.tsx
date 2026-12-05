import type { ReactNode } from "react";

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
  children,
}: {
  tone?: keyof typeof TONE;
  /** Names the notice for assistive technology when its words change. */
  label?: string;
  children: ReactNode;
}) {
  return (
    <div
      role={tone === "bad" ? "alert" : "status"}
      aria-label={label}
      className={`room-notice shadow-brutal-sm relative z-50 mx-3 mb-2 max-w-sm shrink-0 self-end border-2 px-3 py-2 text-sm lg:mx-5 ${TONE[tone]}`}
    >
      {children}
    </div>
  );
}
