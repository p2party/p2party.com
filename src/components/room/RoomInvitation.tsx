import { AlertTitle } from "../alert";

import type { ReactNode } from "react";

/**
 * The room's invitation: "Invite someone", the buttons that copy it or show
 * its QR code, and what the room gives a guest. A words-and-PIN room fills it
 * with its name and PIN; a room kept by its members fills it with its link.
 * It stands above an empty conversation, and the menu's Invite to room opens
 * the same panel in a dialog.
 */
export function RoomInvitation({
  inDialog = false,
  actions,
  feedback,
  children,
}: {
  inDialog?: boolean;
  /** The buttons beside the heading. */
  actions: ReactNode;
  /** What the last action did, announced politely. */
  feedback?: string;
  children: ReactNode;
}) {
  const Heading = inDialog ? AlertTitle : "h2";
  return (
    <section aria-label='Room invitation' className='named-invitation'>
      <div className='invite-heading'>
        <Heading>Invite someone</Heading>
        <div className='flex flex-wrap gap-2'>{actions}</div>
      </div>
      {children}
      <p role='status' className='invite-feedback'>
        {feedback}
      </p>
    </section>
  );
}
