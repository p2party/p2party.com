import {
  readVolunteerInvite,
  volunteerInviteStatus,
  VOLUNTEER_INVITE_INPUT_LIMIT,
} from "../lib/volunteerInvite";

const input = document.querySelector<HTMLTextAreaElement>("#invitation")!;
const status = document.getElementById("status")!;
const details = document.getElementById("details")!;
const title = document.getElementById("title")!;
let expiryTimer: ReturnType<typeof setTimeout>;
input.maxLength = VOLUNTEER_INVITE_INPUT_LIMIT;

function review(code: string): void {
  clearTimeout(expiryTimer);
  input.value = "";
  details.hidden = true;
  try {
    const { issuedAt, expiresAt, maxBytes } = readVolunteerInvite(code);
    const time = (stamp: number) => new Date(stamp).toLocaleString();
    document.getElementById("offered")!.textContent = time(issuedAt);
    document.getElementById("expires")!.textContent = time(expiresAt);
    document.getElementById("budget")!.textContent =
      maxBytes.toLocaleString() + " bytes across both participants";
    details.hidden = false;
    function showDateStatus() {
      const now = Date.now();
      const phase = volunteerInviteStatus({ issuedAt, expiresAt }, now);
      if (phase === "expired") {
        title.textContent = "This offer has expired";
        status.textContent =
          "Ask the person who shared it for a fresh invitation.";
        return;
      }
      if (phase === "upcoming") {
        title.textContent = "This offer is dated in the future";
        status.textContent =
          "Check your device’s clock and the time shown below.";
      } else {
        title.textContent = "A volunteer offered an introduction";
        status.textContent =
          "The volunteer may have withdrawn the offer or closed their browser. This reader works offline and cannot check availability.";
      }
      const next = phase === "upcoming" ? issuedAt : expiresAt;
      // setTimeout accepts only a signed 32-bit delay, including for distant dates.
      expiryTimer = setTimeout(
        showDateStatus,
        Math.min(next - now, 2_147_483_647),
      );
    }
    showDateStatus();
  } catch (error) {
    title.textContent = "Couldn’t read this invitation";
    status.textContent =
      error instanceof Error
        ? error.message
        : "Copy the complete invitation again.";
  }
}

document
  .getElementById("review")!
  .addEventListener("click", () => review(input.value));
if (location.hash) {
  const fragment = location.hash;
  try {
    history.replaceState(null, "", location.href.split("#", 1)[0]);
  } catch {
    // Some browsers restrict changing a local file's history entry.
  }
  review(fragment);
}
