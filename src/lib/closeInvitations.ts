import type { DynamicGroup, RollingView } from "@p2party/rooms";

type Invitations = Pick<
  DynamicGroup,
  "cancelInvite" | "setIntroduction" | "setDoor"
> & {
  contact: { identity: string };
  view():
    Pick<RollingView, "host" | "invitation" | "door" | "arriving"> | undefined;
};

/** Link and PIN changes each need a separate vote on the latest room state.
 * A signed admission can still finish. Never remove an existing member. */
export async function closeRoomInvitations(
  group: Invitations,
  controls: {
    current(): boolean;
    clearCode(): void;
    stopLink(): void;
  },
) {
  const view = () => {
    const state = controls.current() && group.view();
    return state && state.host === group.contact.identity ? state : undefined;
  };
  const interrupted =
    "The room changed. Ask the current host to check invitations.";
  const start = view();
  if (!start) return interrupted;

  let cancelled = false;
  try {
    group.cancelInvite();
    cancelled = true;
  } catch {
    // The SDK refuses to cancel once an admission vote is signed.
  }
  if (cancelled) controls.clearCode();
  if (start.invitation) {
    try {
      await group.setIntroduction(null);
    } catch {
      // Check the certified view below and still try to close words and PIN.
    }
  }
  const afterLink = view();
  if (!afterLink) return interrupted;
  // This also stops a one-use introduction served only by this tab.
  if (!afterLink.invitation) controls.stopLink();
  if (afterLink.door?.state === "on") {
    try {
      await group.setDoor(false);
    } catch {
      // A late vote can change the view even when the call timed out.
    }
  }
  const final = view();
  if (!final) return interrupted;
  const link = !!final.invitation;
  const words = final.door?.state === "on";
  if (!link && afterLink.invitation) controls.stopLink();
  const report = [];
  if (!cancelled) report.push("Couldn’t cancel a pending admission.");
  if (link || words) {
    report.push(link ? "Link revocation unconfirmed." : "Link off.");
    report.push(words ? "Words and PIN still on." : "Words and PIN off.");
  }
  if (report.length) return report.join(" ") + " Check invitations and retry.";
  return final.arriving?.length
    ? "Invitations closed. A guest already being admitted may still join."
    : "Invitations closed. Current members stay in the room.";
}
